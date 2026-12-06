package model

import (
	"errors"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
)

// Team quota engine (TEAM_SUBSCRIPTION_PLAN.md §5): pre-consume, settlement
// and refunds over the three buckets (base, add-on, platform adjust) in both
// independent-seat and shared-pool modes. Every movement appends a ledger
// entry with the balance after the change for reconciliation.

var ErrTeamQuotaInsufficient = common.NewMessage("Team quota is insufficient")

// TeamPreConsumeResult mirrors the split the funding source needs to sync
// RelayInfo and to settle later.
type TeamPreConsumeResult struct {
	TeamId      int    `json:"team_id"`
	MemberId    int    `json:"member_id"`
	SeatId      int    `json:"seat_id"`
	SharedPool  bool   `json:"shared_pool"`
	Amount      int64  `json:"amount"`
	BaseQuota   int64  `json:"base_quota"`
	AddonQuota  int64  `json:"addon_quota"`
	RemainAfter int64  `json:"remain_after"`
	PlanId      int    `json:"plan_id"`
	PlanTitle   string `json:"plan_title"`
}

// teamBaseAvailability computes the base quota still usable by the member
// under the mode rules (§5.2, §5.3):
//
//	independent: min(allocated - used, base_limit - used | unlimited)
//	pool:        pool_granted - pool_used limited by the member cap
func teamBaseAvailability(sharedPool bool, seat *TeamSeat, account *TeamQuotaAccount, member *TeamMember) int64 {
	var baseAvail int64
	if sharedPool {
		baseAvail = account.PoolCycleGranted - account.PoolCycleUsed
	} else {
		baseAvail = seat.AllocatedQuota - seat.CycleUsed
	}
	if member.BaseLimit > 0 {
		memberAvail := member.BaseLimit - member.CycleBaseUsed
		if memberAvail < baseAvail {
			baseAvail = memberAvail
		}
	}
	return baseAvail
}

func teamAddonAvailability(sharedPool bool, seat *TeamSeat, account *TeamQuotaAccount) int64 {
	if sharedPool {
		return account.PoolAddonBalance
	}
	return seat.AddonBalance
}

// GetTeamMemberQuota returns the spendable team balance and cycle usage for a key owner.
func GetTeamMemberQuota(teamId, userId int) (available, used int64, err error) {
	runtime, err := loadTeamRuntime(userId)
	if err != nil {
		return 0, 0, err
	}
	if runtime.Team.Id != teamId || !runtime.Team.CanUseKeys() ||
		!runtime.Member.CanCall() || runtime.Seat == nil || runtime.Seat.Status != TeamSeatStatusActive ||
		runtime.Subscription == nil || runtime.Subscription.Status != TeamSubscriptionStatusActive || runtime.Snapshot == nil {
		return 0, 0, ErrTeamTokenNotFound
	}
	shared := runtime.Snapshot.SharedPoolEnabled
	var account TeamQuotaAccount
	if shared {
		err := DB.First(&account, "team_id = ?", teamId).Error
		if err != nil && !errors.Is(err, gorm.ErrRecordNotFound) {
			return 0, 0, err
		}
	}
	base := max(0, teamBaseAvailability(shared, runtime.Seat, &account, runtime.Member))
	addon := max(0, teamAddonAvailability(shared, runtime.Seat, &account))
	return base + addon, runtime.Member.CycleBaseUsed + runtime.Member.CycleAddonUsed, nil
}

func teamModeSnapshot(sharedPool bool) string {
	if sharedPool {
		return "pool"
	}
	return "seat"
}

// chargeTeamBucketsTx moves the split out of the buckets and writes the
// ledger; the caller has locked seat/account/member rows.
func chargeTeamBucketsTx(tx *gorm.DB, teamId int, sharedPool bool, seat *TeamSeat, account *TeamQuotaAccount, member *TeamMember, baseSplit int64, addonSplit int64, requestId string) (int64, error) {
	if sharedPool {
		account.PoolCycleUsed += baseSplit
		account.PoolAddonBalance -= addonSplit
		if err := tx.Save(account).Error; err != nil {
			return 0, err
		}
	} else {
		seat.CycleUsed += baseSplit
		seat.AddonBalance -= addonSplit
		if err := tx.Save(seat).Error; err != nil {
			return 0, err
		}
	}
	member.CycleBaseUsed += baseSplit
	member.CycleAddonUsed += addonSplit
	member.CycleStandardTokens += StandardTokensFromQuota(baseSplit + addonSplit)
	member.CycleRequests++
	if err := tx.Save(member).Error; err != nil {
		return 0, err
	}
	remainAfter := teamBaseAvailability(sharedPool, seat, account, member) + teamAddonAvailability(sharedPool, seat, account)
	if err := tx.Create(&TeamQuotaLedger{
		TeamId:       teamId,
		Delta:        -(baseSplit + addonSplit),
		BalanceAfter: remainAfter,
		Kind:         TeamLedgerKindConsume,
		SeatId:       seat.Id,
		MemberId:     member.Id,
		RequestId:    requestId,
		Note:         "relay pre-consume (" + teamModeSnapshot(sharedPool) + ")",
	}).Error; err != nil {
		return 0, err
	}
	return remainAfter, nil
}

// releaseTeamBucketsTx reverses a previously charged split and appends the
// ledger entry; used by settlement deltas and refunds.
func releaseTeamBucketsTx(tx *gorm.DB, teamId int, sharedPool bool, seat *TeamSeat, account *TeamQuotaAccount, member *TeamMember, baseSplit int64, addonSplit int64, requestId string, kind string, note string) (int64, error) {
	if sharedPool {
		account.PoolCycleUsed -= baseSplit
		if account.PoolCycleUsed < 0 {
			account.PoolCycleUsed = 0
		}
		account.PoolAddonBalance -= addonSplit
		if err := tx.Save(account).Error; err != nil {
			return 0, err
		}
	} else {
		seat.CycleUsed -= baseSplit
		if seat.CycleUsed < 0 {
			seat.CycleUsed = 0
		}
		seat.AddonBalance -= addonSplit
		if err := tx.Save(seat).Error; err != nil {
			return 0, err
		}
	}
	member.CycleBaseUsed -= baseSplit
	if member.CycleBaseUsed < 0 {
		member.CycleBaseUsed = 0
	}
	member.CycleAddonUsed -= addonSplit
	if member.CycleAddonUsed < 0 {
		member.CycleAddonUsed = 0
	}
	member.CycleStandardTokens -= StandardTokensFromQuota(baseSplit + addonSplit)
	if member.CycleStandardTokens < 0 {
		member.CycleStandardTokens = 0
	}
	if err := tx.Save(member).Error; err != nil {
		return 0, err
	}
	remainAfter := teamBaseAvailability(sharedPool, seat, account, member) + teamAddonAvailability(sharedPool, seat, account)
	if err := tx.Create(&TeamQuotaLedger{
		TeamId:       teamId,
		Delta:        baseSplit + addonSplit,
		BalanceAfter: remainAfter,
		Kind:         kind,
		SeatId:       seat.Id,
		MemberId:     member.Id,
		RequestId:    requestId,
		Note:         note,
	}).Error; err != nil {
		return 0, err
	}
	return remainAfter, nil
}

// PreConsumeTeamQuota reserves amount from the member's base then add-on
// buckets in one transaction (§5.5). The request id makes the whole flow
// idempotent; a repeated call returns the recorded split unchanged.
func PreConsumeTeamQuota(requestId string, teamId int, memberId int, seatId int, tokenId int, modelName string, tokenGroup string, amount int64) (*TeamPreConsumeResult, error) {
	if requestId == "" || teamId <= 0 || memberId <= 0 {
		return nil, common.NewMessage("Invalid team billing parameters")
	}
	if amount <= 0 {
		amount = 1
	}
	var result *TeamPreConsumeResult
	err := DB.Transaction(func(tx *gorm.DB) error {
		existing, err := getTeamUsageRecordTx(tx, requestId)
		if err != nil && !errors.Is(err, gorm.ErrRecordNotFound) {
			return err
		}
		if existing != nil {
			// Already reserved (retry after a lost response): report the
			// recorded split without double charging.
			result = &TeamPreConsumeResult{
				TeamId:     existing.TeamId,
				MemberId:   existing.MemberId,
				SeatId:     existing.SeatId,
				Amount:     existing.Quota,
				BaseQuota:  existing.BaseQuota,
				AddonQuota: existing.AddonQuota,
			}
			return nil
		}

		var team Team
		if err := lockForUpdate(tx).First(&team, "id = ?", teamId).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return common.NewMessage("Team not found")
			}
			return err
		}
		if team.Status != TeamStatusActive {
			return common.NewMessage("Team is not active")
		}
		sub, err := getRunningTeamSubscriptionTx(tx, teamId)
		if err != nil {
			return common.NewMessage("Team subscription is not active")
		}
		if sub.Status != TeamSubscriptionStatusActive {
			return common.NewMessage("Team subscription is not active")
		}
		snapshot, err := ParseTeamBenefitsSnapshot(sub.BenefitsSnapshot)
		if err != nil {
			return err
		}
		sharedPool := snapshot.SharedPoolEnabled

		member, err := lockTeamMemberTx(tx, teamId, memberId)
		if err != nil {
			return err
		}
		if member.Status != TeamMemberStatusActive {
			return common.NewMessage("Team member is not active")
		}
		seat, err := GetTeamSeatForUpdate(tx, teamId, seatId)
		if err != nil {
			return err
		}
		if seat.Status != TeamSeatStatusActive {
			return common.NewMessage("Team seat is not active")
		}
		var account *TeamQuotaAccount
		if sharedPool {
			account, err = GetTeamQuotaAccountForUpdate(tx, teamId)
			if err != nil {
				return err
			}
		}

		baseAvail := teamBaseAvailability(sharedPool, seat, account, member)
		addonAvail := teamAddonAvailability(sharedPool, seat, account)
		if baseAvail+addonAvail < amount {
			return ErrTeamQuotaInsufficient
		}
		baseSplit := min(baseAvail, amount)
		addonSplit := amount - baseSplit

		remainAfter, err := chargeTeamBucketsTx(tx, teamId, sharedPool, seat, account, member, baseSplit, addonSplit, requestId)
		if err != nil {
			return err
		}
		record := &TeamUsageRecord{
			RequestId:  requestId,
			TeamId:     teamId,
			MemberId:   memberId,
			SeatId:     seatId,
			TokenId:    tokenId,
			Model:      modelName,
			Group:      tokenGroup,
			Quota:      amount,
			BaseQuota:  baseSplit,
			AddonQuota: addonSplit,
			Status:     TeamUsageStatusConsumed,
		}
		if err := tx.Create(record).Error; err != nil {
			if isDuplicateKeyError(err) {
				// A concurrent request with the same id won the race.
				result = &TeamPreConsumeResult{
					TeamId: teamId, MemberId: memberId, SeatId: seatId,
					Amount: amount, BaseQuota: baseSplit, AddonQuota: addonSplit,
				}
				return nil
			}
			return err
		}
		result = &TeamPreConsumeResult{
			TeamId:      teamId,
			MemberId:    memberId,
			SeatId:      seatId,
			SharedPool:  sharedPool,
			Amount:      amount,
			BaseQuota:   baseSplit,
			AddonQuota:  addonSplit,
			RemainAfter: remainAfter,
			PlanId:      snapshot.PlanId,
			PlanTitle:   snapshot.PlanTitle,
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return result, nil
}

func getTeamUsageRecordTx(tx *gorm.DB, requestId string) (*TeamUsageRecord, error) {
	if tx == nil {
		tx = DB
	}
	var record TeamUsageRecord
	if err := tx.First(&record, "request_id = ?", requestId).Error; err != nil {
		return nil, err
	}
	return &record, nil
}

// SettleTeamQuotaDelta adjusts a consumed request by delta (positive bills
// more, negative refunds part of the pre-consume) and updates the recorded
// split (§5.5 item 3). Settlement may not overdraw the buckets: a shortfall
// is charged as far as possible and the error logged by the caller (§5.5
// item 5, first phase without debt).
func SettleTeamQuotaDelta(requestId string, delta int64) (*TeamPreConsumeResult, error) {
	if requestId == "" {
		return nil, common.NewMessage("Invalid request id")
	}
	var result *TeamPreConsumeResult
	err := DB.Transaction(func(tx *gorm.DB) error {
		record, err := getTeamUsageRecordTx(tx, requestId)
		if err != nil {
			return err
		}
		if record.Status != TeamUsageStatusConsumed {
			// Refunded or failed records stay untouched.
			return nil
		}
		if delta == 0 {
			record.SettledAt = common.GetTimestamp()
			if err := tx.Save(record).Error; err != nil {
				return err
			}
			result = &TeamPreConsumeResult{
				TeamId: record.TeamId, MemberId: record.MemberId, SeatId: record.SeatId,
				Amount: record.Quota, BaseQuota: record.BaseQuota, AddonQuota: record.AddonQuota,
			}
			return nil
		}
		var team Team
		if err := lockForUpdate(tx).First(&team, "id = ?", record.TeamId).Error; err != nil {
			return err
		}
		sub, err := getRunningTeamSubscriptionTx(tx, team.Id)
		if err != nil {
			return common.NewMessage("Team subscription is not active")
		}
		snapshot, err := ParseTeamBenefitsSnapshot(sub.BenefitsSnapshot)
		if err != nil {
			return err
		}
		sharedPool := snapshot.SharedPoolEnabled
		seat, err := GetTeamSeatForUpdate(tx, team.Id, record.SeatId)
		if err != nil {
			return err
		}
		member, err := lockTeamMemberTx(tx, team.Id, record.MemberId)
		if err != nil {
			return err
		}
		var account *TeamQuotaAccount
		if sharedPool {
			account, err = GetTeamQuotaAccountForUpdate(tx, team.Id)
			if err != nil {
				return err
			}
		}

		if delta > 0 {
			// Charge the shortfall from whichever bucket still has room; a
			// completely exhausted team absorbs what it can (§5.5 item 5).
			baseAvail := teamBaseAvailability(sharedPool, seat, account, member)
			addonAvail := teamAddonAvailability(sharedPool, seat, account)
			baseSplit := min(baseAvail, delta)
			addonSplit := delta - baseSplit
			if addonSplit > addonAvail {
				addonSplit = addonAvail
			}
			charge := baseSplit + addonSplit
			if charge > 0 {
				if _, err := chargeTeamBucketsTx(tx, team.Id, sharedPool, seat, account, member, baseSplit, addonSplit, requestId); err != nil {
					return err
				}
			}
			record.Quota += charge
			record.BaseQuota += baseSplit
			record.AddonQuota += addonSplit
			record.SettledAt = common.GetTimestamp()
			if err := tx.Save(record).Error; err != nil {
				return err
			}
			result = &TeamPreConsumeResult{
				TeamId: team.Id, MemberId: member.Id, SeatId: seat.Id, SharedPool: sharedPool,
				Amount: record.Quota, BaseQuota: record.BaseQuota, AddonQuota: record.AddonQuota,
				PlanId: snapshot.PlanId, PlanTitle: snapshot.PlanTitle,
			}
			return nil
		}

		// Negative delta: return the overcharge following the recorded split
		// in reverse (addon first, then base) (§5.5 item 4).
		returnAmount := -delta
		addonReturn := min(record.AddonQuota, returnAmount)
		baseReturn := returnAmount - addonReturn
		baseReturn = min(baseReturn, record.BaseQuota)
		if baseReturn+addonReturn > 0 {
			if _, err := releaseTeamBucketsTx(tx, team.Id, sharedPool, seat, account, member, baseReturn, addonReturn, requestId, TeamLedgerKindRefund, "settlement refund"); err != nil {
				return err
			}
		}
		record.Quota -= baseReturn + addonReturn
		record.AddonQuota -= addonReturn
		record.BaseQuota -= baseReturn
		record.SettledAt = common.GetTimestamp()
		if err := tx.Save(record).Error; err != nil {
			return err
		}
		result = &TeamPreConsumeResult{
			TeamId: team.Id, MemberId: member.Id, SeatId: seat.Id, SharedPool: sharedPool,
			Amount: record.Quota, BaseQuota: record.BaseQuota, AddonQuota: record.AddonQuota,
			PlanId: snapshot.PlanId, PlanTitle: snapshot.PlanTitle,
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return result, nil
}

// RefundTeamQuota reverses the full consumption of a request (§5.5 item 4)
// and marks the record refunded. Repeated calls are no-ops, so the funding
// source may retry safely.
func RefundTeamQuota(requestId string) error {
	if requestId == "" {
		return common.NewMessage("Invalid request id")
	}
	return DB.Transaction(func(tx *gorm.DB) error {
		record, err := getTeamUsageRecordTx(tx, requestId)
		if err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				// Nothing reserved under this id — nothing to refund.
				return nil
			}
			return err
		}
		if record.Status != TeamUsageStatusConsumed {
			return nil
		}
		if record.Quota <= 0 {
			record.Status = TeamUsageStatusRefunded
			record.SettledAt = common.GetTimestamp()
			return tx.Save(record).Error
		}
		var team Team
		if err := lockForUpdate(tx).First(&team, "id = ?", record.TeamId).Error; err != nil {
			return err
		}
		sub, err := getRunningTeamSubscriptionTx(tx, team.Id)
		if err != nil {
			// The cycle or subscription ended while the request was in
			// flight: the team no longer runs, so nothing can flow back.
			record.Status = TeamUsageStatusRefunded
			record.SettledAt = common.GetTimestamp()
			return tx.Save(record).Error
		}
		snapshot, err := ParseTeamBenefitsSnapshot(sub.BenefitsSnapshot)
		if err != nil {
			return err
		}
		sharedPool := snapshot.SharedPoolEnabled
		seat, err := GetTeamSeatForUpdate(tx, team.Id, record.SeatId)
		if err != nil {
			if errors.Is(err, ErrTeamSeatNotFound) {
				record.Status = TeamUsageStatusRefunded
				record.SettledAt = common.GetTimestamp()
				return tx.Save(record).Error
			}
			return err
		}
		member, err := lockTeamMemberTx(tx, team.Id, record.MemberId)
		if err != nil {
			if errors.Is(err, ErrTeamMemberNotFound) {
				record.Status = TeamUsageStatusRefunded
				record.SettledAt = common.GetTimestamp()
				return tx.Save(record).Error
			}
			return err
		}
		var account *TeamQuotaAccount
		if sharedPool {
			account, err = GetTeamQuotaAccountForUpdate(tx, team.Id)
			if err != nil {
				return err
			}
		}
		if _, err := releaseTeamBucketsTx(tx, team.Id, sharedPool, seat, account, member, record.BaseQuota, record.AddonQuota, requestId, TeamLedgerKindRefund, "request refund"); err != nil {
			return err
		}
		record.Status = TeamUsageStatusRefunded
		record.SettledAt = common.GetTimestamp()
		return tx.Save(record).Error
	})
}

// AdjustTeamSeatAllocation moves an active seat's allocation inside the
// seat's own grant (quota >= used, quota <= granted) so the team total stays
// unchanged (§5.2, §5.4). Shared pool mode has no per-seat allocation.
func AdjustTeamSeatAllocation(teamId int, seatId int, quota int64, operatorId int) error {
	if quota < 0 {
		return common.NewMessage("Allocation cannot be negative")
	}
	err := DB.Transaction(func(tx *gorm.DB) error {
		var team Team
		if err := lockForUpdate(tx).First(&team, "id = ?", teamId).Error; err != nil {
			return err
		}
		if team.Status != TeamStatusActive {
			return common.NewMessage("Team is not active")
		}
		sub, err := getRunningTeamSubscriptionTx(tx, teamId)
		if err != nil {
			return common.NewMessage("Team subscription is not active")
		}
		snapshot, err := ParseTeamBenefitsSnapshot(sub.BenefitsSnapshot)
		if err != nil {
			return err
		}
		if snapshot.SharedPoolEnabled {
			return common.NewMessage("Seat allocation is not available in shared pool mode")
		}
		seat, err := GetTeamSeatForUpdate(tx, teamId, seatId)
		if err != nil {
			return err
		}
		if seat.Status != TeamSeatStatusActive {
			return common.NewMessage("Only active seats can be adjusted")
		}
		if quota < seat.CycleUsed {
			return common.NewMessage("Allocation cannot be lower than the used quota")
		}
		if quota > seat.CycleGranted {
			return common.NewMessage("Allocation cannot exceed the seat grant")
		}
		seat.AllocatedQuota = quota
		if err := tx.Save(seat).Error; err != nil {
			return err
		}
		return InsertTeamAuditLogTx(tx, &TeamAuditLog{
			TeamId: teamId, ActorId: operatorId, Action: "seat.allocation",
			TargetType: "seat", TargetId: seatId,
			Detail: common.LogText("allocated=%d used=%d", quota, seat.CycleUsed),
		})
	})
	if err != nil {
		return err
	}
	purgeTeamRuntimeCacheByTeam(teamId)
	return nil
}

// SetTeamMemberBaseLimit updates the member's base quota cap (§5.4): it
// cannot go below the member's usage and cannot exceed the mode's total.
func SetTeamMemberBaseLimit(teamId int, memberId int, limit int64, operatorId int) error {
	if limit < 0 {
		return common.NewMessage("Base limit cannot be negative")
	}
	err := DB.Transaction(func(tx *gorm.DB) error {
		member, err := lockTeamMemberTx(tx, teamId, memberId)
		if err != nil {
			return err
		}
		if limit > 0 {
			if limit < member.CycleBaseUsed {
				return common.NewMessage("Base limit cannot be lower than the used quota")
			}
			// Transaction-scoped seat lookup: the global DB would starve the
			// single-connection test pool inside an open transaction.
			var seat TeamSeat
			seatErr := tx.First(&seat, "team_id = ? AND member_id = ?", teamId, memberId).Error
			if seatErr == nil && seat.Status == TeamSeatStatusActive && limit > seat.AllocatedQuota {
				return common.NewMessage("Base limit cannot exceed the seat allocation")
			}
			sub, subErr := getRunningTeamSubscriptionTx(tx, teamId)
			if subErr == nil {
				snapshot, snapErr := ParseTeamBenefitsSnapshot(sub.BenefitsSnapshot)
				if snapErr != nil {
					return snapErr
				}
				if snapshot.SharedPoolEnabled {
					account, err := GetTeamQuotaAccountForUpdate(tx, teamId)
					if err != nil {
						return err
					}
					if limit > account.PoolCycleGranted {
						return common.NewMessage("Base limit cannot exceed the pool total")
					}
				}
			}
		}
		member.BaseLimit = limit
		if err := tx.Save(member).Error; err != nil {
			return err
		}
		return InsertTeamAuditLogTx(tx, &TeamAuditLog{
			TeamId: teamId, ActorId: operatorId, Action: "member.base_limit",
			TargetType: "member", TargetId: memberId,
			Detail: common.LogText("limit=%d", limit),
		})
	})
	if err != nil {
		return err
	}
	if userId := memberUserId(teamId, memberId); userId > 0 {
		InvalidateTeamRuntimeCache(userId)
	}
	return nil
}

// ResetDueTeamCycles advances subscriptions whose cycle ended into the next
// cycle, restoring grants and clearing member counters (§4.4, §11.1). The
// last_reset_cycle_end marker keeps the operation idempotent (§11.3).
func ResetDueTeamCycles(limit int) (int, error) {
	if limit <= 0 {
		limit = 300
	}
	now := common.GetTimestamp()
	var subs []*TeamSubscription
	// Only subscriptions renewed past the current cycle reset; an unrenewed
	// subscription expires into grace instead (§4.5).
	if err := DB.Where("status = ? AND cycle_end > 0 AND cycle_end < ? AND end_time > cycle_end",
		TeamSubscriptionStatusActive, now).Limit(limit).Find(&subs).Error; err != nil {
		return 0, err
	}
	reset := 0
	for _, sub := range subs {
		if sub.LastResetCycleEnd == sub.CycleEnd {
			continue
		}
		snapshot, err := ParseTeamBenefitsSnapshot(sub.BenefitsSnapshot)
		if err != nil {
			return reset, err
		}
		err = DB.Transaction(func(tx *gorm.DB) error {
			if err := lockForUpdate(tx).First(&Team{}, "id = ?", sub.TeamId).Error; err != nil {
				return err
			}
			current, err := getRunningTeamSubscriptionTx(tx, sub.TeamId)
			if err != nil {
				return err
			}
			if current.Id != sub.Id || current.Status != TeamSubscriptionStatusActive {
				return nil
			}
			if current.LastResetCycleEnd == current.CycleEnd {
				return nil
			}
			newCycleStart := current.CycleEnd
			newCycleEnd := teamCycleEndTime(newCycleStart, max(snapshot.DurationMonths, 1))
			if newCycleEnd > current.EndTime {
				newCycleEnd = current.EndTime
			}
			if err := startNewTeamCycleTx(tx, current, snapshot, newCycleStart, newCycleEnd); err != nil {
				return err
			}
			current.CycleStart = newCycleStart
			current.CycleEnd = newCycleEnd
			current.LastResetCycleEnd = newCycleStart
			return tx.Model(current).Select("cycle_start", "cycle_end", "last_reset_cycle_end", "updated_at").Updates(current).Error
		})
		if err != nil {
			return reset, err
		}
		reset++
	}
	if reset > 0 {
		purgeTeamRuntimeCacheAll()
	}
	return reset, nil
}
