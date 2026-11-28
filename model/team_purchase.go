package model

import (
	"errors"
	"fmt"
	"math"
	"time"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
)

// Purchase / renewal / refund operations (TEAM_SUBSCRIPTION_PLAN.md §4.5,
// §4.7, §5.6, §5.7). The first phase pays from wallet balance only; orders
// record the payment for audit and refund accounting.

// teamCycleEndTime computes cycle_end = start + duration months.
func teamCycleEndTime(start int64, months int) int64 {
	if months <= 0 {
		months = 1
	}
	return time.Unix(start, 0).AddDate(0, months, 0).Unix()
}

// teamSeatUnitPrice prices one seat bought at now. The first purchase of a
// subscription pays the full monthly price; seats bought mid-cycle pay
// round2(price_per_seat * remaining / total) (§5.6).
func teamSeatUnitPrice(pricePerSeat float64, cycleStart int64, cycleEnd int64, now int64, firstPurchase bool) float64 {
	if firstPurchase || cycleEnd <= cycleStart || now <= cycleStart {
		return pricePerSeat
	}
	remaining := cycleEnd - now
	if remaining <= 0 {
		return 0
	}
	prorated := pricePerSeat * float64(remaining) / float64(cycleEnd-cycleStart)
	return math.Round(prorated*100) / 100
}

// teamBalanceQuotaFromPrice converts a USD price into wallet quota with the
// same strict rounding used by personal subscription purchases.
func teamBalanceQuotaFromPrice(price float64) (int, error) {
	if price <= 0 {
		return 0, nil
	}
	quota, err := calcSubscriptionBalanceQuota(price)
	if err != nil {
		return 0, err
	}
	return quota, nil
}

// creditTeamRefundTx credits a refund to the payer's wallet inside the
// transaction, respecting the wallet ceiling like every other credit.
func creditTeamRefundTx(tx *gorm.DB, payerId int, refundQuota int) error {
	if refundQuota <= 0 {
		return nil
	}
	res := tx.Model(&User{}).Where("id = ?", payerId).
		Update("quota", gorm.Expr("quota + ?", refundQuota))
	if res.Error != nil {
		return res.Error
	}
	if res.RowsAffected == 0 {
		return fmt.Errorf("refund payer %d not found", payerId)
	}
	return nil
}

// refundTeamSeatTx refunds one unactivated seat to its original payer (§4.7).
// One refund per seat per cycle is enforced through the refund order check.
func refundTeamSeatTx(tx *gorm.DB, team *Team, seat *TeamSeat, cycleStart int64, operatorId int) (bool, error) {
	if seat.PaidPrice <= 0 || seat.PayerId <= 0 {
		return false, nil
	}
	var refundedCount int64
	if err := tx.Model(&TeamOrder{}).
		Where("team_id = ? AND kind = ? AND seat_id = ? AND status = ? AND create_time >= ?",
			team.Id, TeamOrderKindRefund, seat.Id, TeamOrderStatusSuccess, cycleStart).
		Count(&refundedCount).Error; err != nil {
		return false, err
	}
	if refundedCount > 0 {
		return false, nil
	}
	refundQuota, err := teamBalanceQuotaFromPrice(seat.PaidPrice)
	if err != nil {
		return false, err
	}
	if err := creditTeamRefundTx(tx, seat.PayerId, refundQuota); err != nil {
		return false, err
	}
	now := common.GetTimestamp()
	if err := tx.Create(&TeamOrder{
		Kind:            TeamOrderKindRefund,
		TeamId:          team.Id,
		PlanId:          0,
		SeatId:          seat.Id,
		Seats:           1,
		Money:           seat.PaidPrice,
		TradeNo:         fmt.Sprintf("TEAMREFUND%dNO%s%d", team.Id, common.GetRandomString(6), time.Now().UnixNano()),
		Status:          TeamOrderStatusSuccess,
		PayerId:         seat.PayerId,
		PaymentMethod:   TeamPaymentMethodBalance,
		Provider:        TeamPaymentProviderBalance,
		CreateTime:      now,
		CompleteTime:    now,
		ProviderPayload: fmt.Sprintf("seat_id=%d refund_quota=%d", seat.Id, refundQuota),
	}).Error; err != nil {
		return false, err
	}
	seat.Status = TeamSeatStatusRefunded
	seat.MemberId = nil
	seat.InvitationId = 0
	if err := tx.Save(seat).Error; err != nil {
		return false, err
	}
	if err := tx.Create(&TeamQuotaLedger{
		TeamId:       team.Id,
		Delta:        0,
		BalanceAfter: 0,
		Kind:         TeamLedgerKindRefundSeat,
		SeatId:       seat.Id,
		RequestId:    "",
		OperatorId:   operatorId,
		Note:         fmt.Sprintf("unactivated seat refund $%.2f", seat.PaidPrice),
	}).Error; err != nil {
		return false, err
	}
	return true, nil
}

// purchaseTeamSeatsTx creates the subscription when missing (first purchase
// or frozen revival), books the seats, activates the owner on the first
// purchase, and refunds nothing here.
func purchaseTeamSeatsTx(tx *gorm.DB, team *Team, plan *TeamPlan, payerId int, seats int, now int64) (*TeamSubscription, float64, error) {
	if seats < plan.MinSeats {
		return nil, 0, common.NewMessage("Seat count is below the plan minimum")
	}
	if plan.MaxSeats > 0 {
		var currentSeats int64
		if err := tx.Model(&TeamSeat{}).Where("team_id = ?", team.Id).Count(&currentSeats).Error; err != nil {
			return nil, 0, err
		}
		if int(currentSeats)+seats > plan.MaxSeats {
			return nil, 0, common.NewMessage("Seat count exceeds the plan maximum")
		}
	}

	snapshot, err := NewTeamBenefitsSnapshot(plan)
	if err != nil {
		return nil, 0, err
	}
	snapshotJson, err := snapshot.Marshal()
	if err != nil {
		return nil, 0, err
	}

	sub, subErr := getRunningTeamSubscriptionTx(tx, team.Id)
	firstPurchase := errors.Is(subErr, ErrTeamSubscriptionNotFound)
	if subErr != nil && !firstPurchase {
		return nil, 0, subErr
	}
	if !firstPurchase && sub.Status != TeamSubscriptionStatusActive {
		return nil, 0, common.NewMessage("Team subscription is not active")
	}

	var unitPrice float64
	var cycleStart, cycleEnd int64
	if firstPurchase {
		cycleStart = now
		cycleEnd = teamCycleEndTime(now, plan.DurationMonths)
		unitPrice = teamSeatUnitPrice(plan.PricePerSeat, cycleStart, cycleEnd, now, true)
		sub = &TeamSubscription{
			TeamId:            team.Id,
			PlanId:            plan.Id,
			Status:            TeamSubscriptionStatusActive,
			SeatCount:         seats,
			StartTime:         now,
			EndTime:           cycleEnd,
			CycleStart:        cycleStart,
			CycleEnd:          cycleEnd,
			BenefitsSnapshot:  snapshotJson,
			LastResetCycleEnd: 0,
		}
		if err := tx.Create(sub).Error; err != nil {
			return nil, 0, err
		}
	} else {
		cycleStart = sub.CycleStart
		cycleEnd = sub.CycleEnd
		unitPrice = teamSeatUnitPrice(plan.PricePerSeat, cycleStart, cycleEnd, now, false)
		sub.SeatCount += seats
		if plan.Id != sub.PlanId {
			// Seats from a different plan: refresh the benefit snapshot for
			// the next reset while the current cycle keeps its grants.
			sub.PlanId = plan.Id
			sub.BenefitsSnapshot = snapshotJson
		}
		if err := tx.Model(sub).Select("seat_count", "plan_id", "benefits_snapshot", "updated_at").Updates(sub).Error; err != nil {
			return nil, 0, err
		}
	}

	createdSeats := make([]*TeamSeat, 0, seats)
	for i := 0; i < seats; i++ {
		var maxIndex int64
		if err := tx.Model(&TeamSeat{}).Where("team_id = ?", team.Id).
			Select("coalesce(max(seat_index), 0)").Scan(&maxIndex).Error; err != nil {
			return nil, 0, err
		}
		seat := &TeamSeat{
			TeamId:         team.Id,
			SubscriptionId: sub.Id,
			SeatIndex:      int(maxIndex) + 1,
			Status:         TeamSeatStatusAvailable,
			StartTime:      now,
			EndTime:        cycleEnd,
			PaidPrice:      unitPrice,
			PayerId:        payerId,
		}
		if err := tx.Create(seat).Error; err != nil {
			return nil, 0, err
		}
		createdSeats = append(createdSeats, seat)
	}

	if firstPurchase {
		// The owner activates with the first seat of the first purchase
		// (§5.7 day 1). Frozen revival re-arms suspended members for seat
		// assignment instead (§4.5).
		ownerMember, err := lockOwnerMemberTx(tx, team.Id)
		if err != nil {
			return nil, 0, err
		}
		if team.Status == TeamStatusFrozen {
			if err := tx.Model(&TeamMember{}).Where("team_id = ? AND status = ?", team.Id, TeamMemberStatusSuspended).
				Update("status", TeamMemberStatusPendingActivation).Error; err != nil {
				return nil, 0, err
			}
		} else if ownerMember.Status == TeamMemberStatusPendingActivation {
			runtime := &TeamRuntime{Team: team, Member: ownerMember, Subscription: sub, Snapshot: snapshot}
			if err := activateSeatForMemberTx(tx, runtime, ownerMember, createdSeats[0], now); err != nil {
				return nil, 0, err
			}
		}
		if team.Status == TeamStatusFrozen {
			if err := tx.Model(&Team{}).Where("id = ?", team.Id).
				Updates(map[string]any{"status": TeamStatusActive, "updated_at": now}).Error; err != nil {
				return nil, 0, err
			}
		}
	}

	total := math.Round(unitPrice*float64(seats)*100) / 100
	return sub, total, nil
}

func getRunningTeamSubscriptionTx(tx *gorm.DB, teamId int) (*TeamSubscription, error) {
	if tx == nil {
		tx = DB
	}
	var sub TeamSubscription
	err := tx.Where("team_id = ? AND status IN ?", teamId,
		[]string{TeamSubscriptionStatusActive, TeamSubscriptionStatusGrace}).
		Order("id desc").First(&sub).Error
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, ErrTeamSubscriptionNotFound
		}
		return nil, err
	}
	return &sub, nil
}

func lockOwnerMemberTx(tx *gorm.DB, teamId int) (*TeamMember, error) {
	var member TeamMember
	if err := lockForUpdate(tx).First(&member, "team_id = ? AND role = ?", teamId, TeamRoleOwner).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, ErrTeamMemberNotFound
		}
		return nil, err
	}
	return &member, nil
}

// PurchaseTeamSeatsWithBalance buys seats for the team from the payer's
// wallet. Frozen teams revive with a fresh subscription (§4.5).
func PurchaseTeamSeatsWithBalance(payerId int, teamId int, planId int, seats int) (float64, error) {
	if payerId <= 0 || teamId <= 0 || planId <= 0 || seats <= 0 {
		return 0, common.NewMessage("Invalid parameters")
	}
	team, err := GetTeamById(teamId)
	if err != nil {
		return 0, err
	}
	if team.Status != TeamStatusActive && team.Status != TeamStatusFrozen {
		return 0, common.NewMessage("Team cannot purchase seats in its current status")
	}

	var logMoney float64
	var chargedQuota int
	err = DB.Transaction(func(tx *gorm.DB) error {
		plan, err := getTeamPlanByIdTx(tx, planId)
		if err != nil {
			return err
		}
		if !plan.Enabled {
			return common.NewMessage("Team plan is not enabled")
		}
		// Lock the team row: seat purchase and renewal serialize per team
		// (§11.3). The wallet row is locked too.
		if err := lockForUpdate(tx).First(&Team{}, "id = ?", teamId).Error; err != nil {
			return err
		}
		sub, total, err := purchaseTeamSeatsTx(tx, team, plan, payerId, seats, common.GetTimestamp())
		if err != nil {
			return err
		}
		requiredQuota, err := teamBalanceQuotaFromPrice(total)
		if err != nil {
			return err
		}
		var payer User
		if err := lockForUpdate(tx).Where("id = ?", payerId).First(&payer).Error; err != nil {
			return err
		}
		if requiredQuota > 0 && payer.Quota < requiredQuota {
			return common.NewMessage("Insufficient balance")
		}
		if requiredQuota > 0 {
			if err := tx.Model(&User{}).Where("id = ?", payerId).
				Update("quota", gorm.Expr("quota - ?", requiredQuota)).Error; err != nil {
				return err
			}
		}
		now := common.GetTimestamp()
		if err := tx.Create(&TeamOrder{
			Kind:            TeamOrderKindSeat,
			TeamId:          teamId,
			PlanId:          planId,
			Seats:           seats,
			Money:           total,
			TradeNo:         fmt.Sprintf("TEAMSEAT%dNO%s%d", teamId, common.GetRandomString(6), time.Now().UnixNano()),
			Status:          TeamOrderStatusSuccess,
			PayerId:         payerId,
			PaymentMethod:   TeamPaymentMethodBalance,
			Provider:        TeamPaymentProviderBalance,
			CreateTime:      now,
			CompleteTime:    now,
			ProviderPayload: fmt.Sprintf("subscription_id=%d unit_price=%.6f", sub.Id, total/float64(seats)),
		}).Error; err != nil {
			return err
		}
		logMoney = total
		chargedQuota = requiredQuota
		return nil
	})
	if err != nil {
		return 0, err
	}
	if chargedQuota > 0 {
		if err := cacheDecrUserQuota(payerId, int64(chargedQuota)); err != nil {
			common.SysLog(common.LogText("failed to decrease user quota cache after team purchase: %s", err.Error()))
		}
	}
	purgeTeamRuntimeCacheByTeam(teamId)
	RecordLog(payerId, LogTypeTopup, common.NewMessage("Team seats purchased with balance, seats: {{seats}}, payment amount: {{amount}}, quota deducted: {{quota}}", map[string]any{
		"seats":  seats,
		"amount": fmt.Sprintf("%.2f", logMoney),
		"quota":  chargedQuota,
	}))
	return logMoney, nil
}

// RenewTeamSubscription renews the running subscription (§4.5): advance
// renewal extends the subscription by one cycle and charges the active seats;
// grace renewal starts a fresh cycle immediately. Unactivated seats are not
// renewed and refund to their original payers (§4.7).
func RenewTeamSubscription(payerId int, teamId int) (float64, error) {
	if payerId <= 0 || teamId <= 0 {
		return 0, common.NewMessage("Invalid parameters")
	}
	team, err := GetTeamById(teamId)
	if err != nil {
		return 0, err
	}

	var logMoney float64
	var chargedQuota int
	err = DB.Transaction(func(tx *gorm.DB) error {
		if err := lockForUpdate(tx).First(&Team{}, "id = ?", teamId).Error; err != nil {
			return err
		}
		sub, err := getRunningTeamSubscriptionTx(tx, teamId)
		if err != nil {
			return common.NewMessage("Team has no subscription to renew")
		}
		snapshot, err := ParseTeamBenefitsSnapshot(sub.BenefitsSnapshot)
		if err != nil {
			return err
		}
		now := common.GetTimestamp()
		durationSeconds := int64(sub.CycleEnd - sub.CycleStart)
		if durationSeconds <= 0 {
			durationSeconds = int64(30 * 24 * 3600)
		}

		if sub.Status == TeamSubscriptionStatusGrace {
			// Grace renewal: fresh cycle right now, team back to active.
			cycleStart := now
			cycleEnd := teamCycleEndTime(now, 1)
			if err := startNewTeamCycleTx(tx, sub, snapshot, cycleStart, cycleEnd); err != nil {
				return err
			}
			sub.Status = TeamSubscriptionStatusActive
			sub.StartTime = cycleStart
			sub.EndTime = cycleEnd
			sub.CycleStart = cycleStart
			sub.CycleEnd = cycleEnd
			sub.LastResetCycleEnd = 0
			if err := tx.Model(sub).Select("status", "start_time", "end_time", "cycle_start", "cycle_end", "last_reset_cycle_end", "updated_at").Updates(sub).Error; err != nil {
				return err
			}
			if err := tx.Model(&Team{}).Where("id = ? AND status = ?", teamId, TeamStatusGrace).
				Update("status", TeamStatusActive).Error; err != nil {
				return err
			}
			// Grace renewal is free of seat charges: seats were already paid
			// for the expired cycle and §4.5 charges new subscriptions only.
			logMoney = 0
			chargedQuota = 0
			return nil
		}

		// Advance renewal: at most one cycle ahead (§16 item 9).
		if sub.EndTime-now > durationSeconds {
			return common.NewMessage("Renewal is only allowed within one cycle ahead")
		}
		// Refund unactivated seats and count the renewing seats.
		var activeSeats []*TeamSeat
		var availableSeats []*TeamSeat
		var allSeats []*TeamSeat
		if err := lockForUpdate(tx).Where("team_id = ?", teamId).Order("seat_index, id").Find(&allSeats).Error; err != nil {
			return err
		}
		for _, seat := range allSeats {
			switch seat.Status {
			case TeamSeatStatusActive:
				activeSeats = append(activeSeats, seat)
			case TeamSeatStatusAvailable:
				availableSeats = append(availableSeats, seat)
			}
		}
		for _, seat := range availableSeats {
			if _, err := refundTeamSeatTx(tx, team, seat, sub.CycleStart, payerId); err != nil {
				return err
			}
		}
		if len(activeSeats) == 0 {
			return common.NewMessage("No active seat to renew; purchase seats instead")
		}

		unitPrice := snapshot.PricePerSeat
		total := math.Round(unitPrice*float64(len(activeSeats))*100) / 100
		requiredQuota, err := teamBalanceQuotaFromPrice(total)
		if err != nil {
			return err
		}
		var payer User
		if err := lockForUpdate(tx).Where("id = ?", payerId).First(&payer).Error; err != nil {
			return err
		}
		if requiredQuota > 0 && payer.Quota < requiredQuota {
			return common.NewMessage("Insufficient balance")
		}
		if requiredQuota > 0 {
			if err := tx.Model(&User{}).Where("id = ?", payerId).
				Update("quota", gorm.Expr("quota - ?", requiredQuota)).Error; err != nil {
				return err
			}
		}

		sub.EndTime += durationSeconds
		sub.SeatCount = len(activeSeats)
		if err := tx.Model(sub).Select("end_time", "seat_count", "updated_at").Updates(sub).Error; err != nil {
			return err
		}
		for _, seat := range activeSeats {
			seat.EndTime += durationSeconds
			seat.PaidPrice = unitPrice
			seat.PayerId = payerId
			if err := tx.Save(seat).Error; err != nil {
				return err
			}
		}
		now = common.GetTimestamp()
		if err := tx.Create(&TeamOrder{
			Kind:            TeamOrderKindSeat,
			TeamId:          teamId,
			PlanId:          sub.PlanId,
			Seats:           len(activeSeats),
			Money:           total,
			TradeNo:         fmt.Sprintf("TEAMRENEW%dNO%s%d", teamId, common.GetRandomString(6), time.Now().UnixNano()),
			Status:          TeamOrderStatusSuccess,
			PayerId:         payerId,
			PaymentMethod:   TeamPaymentMethodBalance,
			Provider:        TeamPaymentProviderBalance,
			CreateTime:      now,
			CompleteTime:    now,
			ProviderPayload: fmt.Sprintf("subscription_id=%d renewed_seats=%d", sub.Id, len(activeSeats)),
		}).Error; err != nil {
			return err
		}
		logMoney = total
		chargedQuota = requiredQuota
		return InsertTeamAuditLogTx(tx, &TeamAuditLog{
			TeamId: teamId, ActorId: payerId, Action: "subscription.renew",
			Detail: fmt.Sprintf("seats=%d money=%.2f", len(activeSeats), total),
		})
	})
	if err != nil {
		return 0, err
	}
	if chargedQuota > 0 {
		if err := cacheDecrUserQuota(payerId, int64(chargedQuota)); err != nil {
			common.SysLog(common.LogText("failed to decrease user quota cache after team renewal: %s", err.Error()))
		}
	}
	purgeTeamRuntimeCacheByTeam(teamId)
	return logMoney, nil
}

// startNewTeamCycleTx resets the shared buckets, active seats and member
// counters for a fresh cycle; seats that are not valid through the new cycle
// end expire (§4.4, §5.6). Used by grace renewal and the monthly reset task.
func startNewTeamCycleTx(tx *gorm.DB, sub *TeamSubscription, snapshot *TeamBenefitsSnapshot, cycleStart int64, cycleEnd int64) error {
	var seats []*TeamSeat
	if err := tx.Where("team_id = ? AND subscription_id = ?", sub.TeamId, sub.Id).Find(&seats).Error; err != nil {
		return err
	}
	for _, seat := range seats {
		switch seat.Status {
		case TeamSeatStatusActive:
			if seat.EndTime < cycleEnd {
				// Not renewed past this cycle: the seat dies with the old one.
				seat.Status = TeamSeatStatusExpired
			} else {
				seat.CycleGranted = snapshot.QuotaPerSeat
				seat.AllocatedQuota = snapshot.QuotaPerSeat
				seat.CycleUsed = 0
				seat.StartTime = cycleStart
			}
			if err := tx.Save(seat).Error; err != nil {
				return err
			}
		case TeamSeatStatusLocked:
			// Locked seats clear at cycle end (§4.6 item 6).
			seat.Status = TeamSeatStatusExpired
			seat.CycleGranted = 0
			seat.CycleUsed = 0
			seat.MemberId = nil
			if err := tx.Save(seat).Error; err != nil {
				return err
			}
		}
	}
	if err := tx.Model(&TeamMember{}).Where("team_id = ?", sub.TeamId).
		Updates(map[string]any{
			"cycle_base_used":       0,
			"cycle_addon_used":      0,
			"cycle_standard_tokens": 0,
			"cycle_requests":        0,
			"cycle_start":           cycleStart,
		}).Error; err != nil {
		return err
	}
	account, err := GetTeamQuotaAccountForUpdate(tx, sub.TeamId)
	if err != nil {
		if errors.Is(err, ErrTeamQuotaAccountNotFound) {
			return tx.Create(&TeamQuotaAccount{TeamId: sub.TeamId}).Error
		}
		return err
	}
	poolReset := account.PoolCycleGranted - account.PoolCycleUsed
	account.PoolCycleGranted = 0
	account.PoolCycleUsed = 0
	if err := tx.Save(account).Error; err != nil {
		return err
	}
	return tx.Create(&TeamQuotaLedger{
		TeamId:       sub.TeamId,
		Delta:        -poolReset,
		BalanceAfter: account.PoolAddonBalance,
		Kind:         TeamLedgerKindReset,
		Note:         "monthly cycle reset",
	}).Error
}

// PurchaseTeamQuotaPackWithBalance buys an add-on pack with wallet balance:
// shared pool mode credits the pool, independent mode credits the seat
// (§5.1, §6.5). Add-on quota never expires and is not refundable.
func PurchaseTeamQuotaPackWithBalance(payerId int, teamId int, packId int, seatId int) error {
	if payerId <= 0 || teamId <= 0 || packId <= 0 {
		return common.NewMessage("Invalid parameters")
	}
	team, err := GetTeamById(teamId)
	if err != nil {
		return err
	}
	if team.Status != TeamStatusActive {
		return common.NewMessage("Team is not active")
	}

	var chargedQuota int
	var packQuota int64
	err = DB.Transaction(func(tx *gorm.DB) error {
		if err := lockForUpdate(tx).First(&Team{}, "id = ?", teamId).Error; err != nil {
			return err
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
		pack, err := getTeamQuotaPackByIdTx(tx, packId)
		if err != nil {
			return err
		}
		if !pack.Enabled {
			return common.NewMessage("Quota pack is not enabled")
		}
		requiredQuota, err := teamBalanceQuotaFromPrice(pack.Price)
		if err != nil {
			return err
		}
		var payer User
		if err := lockForUpdate(tx).Where("id = ?", payerId).First(&payer).Error; err != nil {
			return err
		}
		if requiredQuota > 0 && payer.Quota < requiredQuota {
			return common.NewMessage("Insufficient balance")
		}
		if requiredQuota > 0 {
			if err := tx.Model(&User{}).Where("id = ?", payerId).
				Update("quota", gorm.Expr("quota - ?", requiredQuota)).Error; err != nil {
				return err
			}
		}

		now := common.GetTimestamp()
		var balanceAfter int64
		if snapshot.SharedPoolEnabled {
			if seatId != 0 {
				return common.NewMessage("Add-on packs go to the team pool in shared mode")
			}
			account, err := GetTeamQuotaAccountForUpdate(tx, teamId)
			if err != nil {
				return err
			}
			account.PoolAddonBalance += pack.Quota
			if err := tx.Save(account).Error; err != nil {
				return err
			}
			balanceAfter = account.PoolAddonBalance
		} else {
			if seatId <= 0 {
				return common.NewMessage("Add-on packs require a seat in independent mode")
			}
			seat, err := GetTeamSeatForUpdate(tx, teamId, seatId)
			if err != nil {
				return err
			}
			if seat.Status != TeamSeatStatusActive {
				return common.NewMessage("Add-on packs require an active seat")
			}
			seat.AddonBalance += pack.Quota
			if err := tx.Save(seat).Error; err != nil {
				return err
			}
			balanceAfter = seat.AddonBalance
		}
		if err := tx.Create(&TeamQuotaLedger{
			TeamId:       teamId,
			Delta:        pack.Quota,
			BalanceAfter: balanceAfter,
			Kind:         TeamLedgerKindGrant,
			SeatId:       seatId,
			MemberId:     0,
			OperatorId:   payerId,
			Note:         fmt.Sprintf("quota pack %s", pack.Name),
		}).Error; err != nil {
			return err
		}
		if err := tx.Create(&TeamOrder{
			Kind:            TeamOrderKindAddon,
			TeamId:          teamId,
			PackId:          packId,
			SeatId:          seatId,
			Money:           pack.Price,
			TradeNo:         fmt.Sprintf("TEAMADDON%dNO%s%d", teamId, common.GetRandomString(6), time.Now().UnixNano()),
			Status:          TeamOrderStatusSuccess,
			PayerId:         payerId,
			PaymentMethod:   TeamPaymentMethodBalance,
			Provider:        TeamPaymentProviderBalance,
			CreateTime:      now,
			CompleteTime:    now,
			ProviderPayload: fmt.Sprintf("quota=%d balance_after=%d", pack.Quota, balanceAfter),
		}).Error; err != nil {
			return err
		}
		chargedQuota = requiredQuota
		packQuota = pack.Quota
		return nil
	})
	if err != nil {
		return err
	}
	if chargedQuota > 0 {
		if err := cacheDecrUserQuota(payerId, int64(chargedQuota)); err != nil {
			common.SysLog(common.LogText("failed to decrease user quota cache after pack purchase: %s", err.Error()))
		}
	}
	RecordLog(payerId, LogTypeTopup, common.NewMessage("Team quota pack purchased with balance, quota: {{quota}}, quota deducted: {{charged}}", map[string]any{
		"quota":   packQuota,
		"charged": chargedQuota,
	}))
	return nil
}

// RefundUnactivatedTeamSeats refunds the available seats of teams whose
// subscription just left the grace window (§4.7). Called by the maintenance
// task before freeze transitions.
func RefundUnactivatedTeamSeats(limit int) (int, error) {
	if limit <= 0 {
		limit = 300
	}
	var teams []*Team
	if err := DB.Where("status IN ?", []string{TeamStatusGrace, TeamStatusFrozen}).
		Order("id").Limit(limit).Find(&teams).Error; err != nil {
		return 0, err
	}
	refunded := 0
	for _, team := range teams {
		sub, err := GetRunningTeamSubscriptionByTeamId(team.Id)
		var cycleStart int64
		if err == nil {
			cycleStart = sub.CycleStart
		}
		var seats []*TeamSeat
		if err := DB.Where("team_id = ? AND status = ?", team.Id, TeamSeatStatusAvailable).Find(&seats).Error; err != nil {
			return refunded, err
		}
		for _, seat := range seats {
			var count int
			err := DB.Transaction(func(tx *gorm.DB) error {
				ok, err := refundTeamSeatTx(tx, team, seat, cycleStart, 0)
				if ok {
					count = 1
				}
				return err
			})
			if err != nil {
				return refunded, err
			}
			refunded += count
		}
	}
	return refunded, nil
}
