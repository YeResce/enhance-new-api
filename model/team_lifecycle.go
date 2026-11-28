package model

import (
	"errors"
	"math"
	"strconv"
	"sync"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/pkg/cachex"
	"github.com/samber/hot"
	"gorm.io/gorm"
)

// Grace period before a frozen team (§4.1, §4.5).
const TeamGraceDays = 14

// Standard token conversion for seat release thresholds (§4.6): 1 USD of
// consumed quota equals teamStandardTokensPerUSD standard tokens. Image,
// video and task consumption convert through quota, so cheap-token spam
// cannot dodge the threshold. Adjustable globally (§16 item 7).
var teamStandardTokensPerUSD int64 = 1_000_000

func SetTeamStandardTokensPerUSD(v int64) {
	if v > 0 {
		teamStandardTokensPerUSD = v
	}
}

func GetTeamStandardTokensPerUSD() int64 {
	return teamStandardTokensPerUSD
}

// StandardTokensFromQuota converts consumed quota into standard tokens:
// floor(quota / QuotaPerUnit * StandardTokensPerUSD).
func StandardTokensFromQuota(quota int64) int64 {
	if quota <= 0 {
		return 0
	}
	return int64(float64(quota) / common.QuotaPerUnit * float64(teamStandardTokensPerUSD))
}

// ---------------------------------------------------------------------------
// Runtime snapshot used by token authentication and team self views (§8.2)
// ---------------------------------------------------------------------------

// TeamRuntime bundles everything a relay request needs about the caller's
// team: membership, seat, running subscription and the frozen benefit
// snapshot. Seat and subscription stay nil when not purchased yet.
type TeamRuntime struct {
	Team         *Team                 `json:"team"`
	Member       *TeamMember           `json:"member"`
	Seat         *TeamSeat             `json:"seat"`
	Subscription *TeamSubscription     `json:"subscription"`
	Snapshot     *TeamBenefitsSnapshot `json:"snapshot"`
}

const teamRuntimeCacheNamespace = "new-api:team_runtime:v1"

var (
	teamRuntimeCacheOnce sync.Once
	teamRuntimeCache     *cachex.HybridCache[TeamRuntime]
)

func teamRuntimeCacheTTL() time.Duration {
	// Short TTL so membership and subscription changes propagate quickly
	// even without an explicit invalidation (§11.2).
	ttlSeconds := common.GetEnvOrDefault("TEAM_RUNTIME_CACHE_TTL", 60)
	if ttlSeconds <= 0 {
		ttlSeconds = 60
	}
	return time.Duration(ttlSeconds) * time.Second
}

func teamRuntimeCacheCapacity() int {
	capacity := common.GetEnvOrDefault("TEAM_RUNTIME_CACHE_CAP", 10000)
	if capacity <= 0 {
		capacity = 10000
	}
	return capacity
}

func getTeamRuntimeCache() *cachex.HybridCache[TeamRuntime] {
	teamRuntimeCacheOnce.Do(func() {
		teamRuntimeCache = cachex.NewHybridCache[TeamRuntime](cachex.HybridCacheConfig[TeamRuntime]{
			Namespace: cachex.Namespace(teamRuntimeCacheNamespace),
			Redis:     common.RDB,
			RedisEnabled: func() bool {
				return common.RedisEnabled && common.RDB != nil
			},
			RedisCodec: cachex.JSONCodec[TeamRuntime]{},
			Memory: func() *hot.HotCache[string, TeamRuntime] {
				return hot.NewHotCache[string, TeamRuntime](hot.LRU, teamRuntimeCacheCapacity()).
					WithTTL(teamRuntimeCacheTTL()).
					WithJanitor().
					Build()
			},
		})
	})
	return teamRuntimeCache
}

// InvalidateTeamRuntimeCache drops the caller's cached runtime; every team
// membership or subscription mutation must call it (§11.2).
func InvalidateTeamRuntimeCache(userId int) {
	if userId <= 0 {
		return
	}
	_, _ = getTeamRuntimeCache().DeleteMany([]string{strconv.Itoa(userId)})
}

// GetTeamRuntime loads the caller's team runtime read-through cache.
// ErrTeamMemberNotFound means the user belongs to no team.
func GetTeamRuntime(userId int) (*TeamRuntime, error) {
	if userId <= 0 {
		return nil, ErrTeamMemberNotFound
	}
	key := strconv.Itoa(userId)
	if cached, found, err := getTeamRuntimeCache().Get(key); err == nil && found {
		return &cached, nil
	}
	runtime, err := loadTeamRuntime(userId)
	if err != nil {
		return nil, err
	}
	_ = getTeamRuntimeCache().SetWithTTL(key, *runtime, teamRuntimeCacheTTL())
	return runtime, nil
}

func loadTeamRuntime(userId int) (*TeamRuntime, error) {
	member, err := GetTeamMemberByUserId(userId)
	if err != nil {
		return nil, err
	}
	team, err := GetTeamById(member.TeamId)
	if err != nil {
		return nil, err
	}
	runtime := &TeamRuntime{Team: team, Member: member}
	if seat, seatErr := GetTeamSeatByMember(team.Id, member.Id); seatErr == nil {
		runtime.Seat = seat
	}
	if sub, subErr := GetRunningTeamSubscriptionByTeamId(team.Id); subErr == nil {
		runtime.Subscription = sub
		if snapshot, snapErr := ParseTeamBenefitsSnapshot(sub.BenefitsSnapshot); snapErr == nil {
			runtime.Snapshot = snapshot
		}
	}
	return runtime, nil
}

// ---------------------------------------------------------------------------
// Team creation / rename / dissolution (§4.8)
// ---------------------------------------------------------------------------

// CreateTeamForUser creates the team plus its owner membership and quota
// account. The owner starts pending_activation and gets a seat when the first
// subscription is purchased (§4.1, §5.7 day 1).
func CreateTeamForUser(owner *User, name string) (*Team, error) {
	if owner == nil || owner.Id <= 0 {
		return nil, common.NewMessage("Invalid user")
	}
	if _, err := GetTeamMemberByUserId(owner.Id); err == nil {
		return nil, common.NewMessage("You already belong to a team")
	}
	team, err := CreateTeamWithOwner(owner.Id, name)
	if err != nil {
		return nil, err
	}
	InsertTeamAuditLog(&TeamAuditLog{
		TeamId:  team.Id,
		ActorId: owner.Id,
		Action:  "team.create",
	})
	return team, nil
}

// CreateTeamWithOwner wraps team, owner membership and quota account in one
// transaction. Owner uniqueness is enforced by the unique index and a
// pre-check; the duplicate path returns ErrTeamAlreadyExists.
func CreateTeamWithOwner(ownerId int, name string) (*Team, error) {
	if len(name) < 2 || len(name) > 40 {
		return nil, common.NewMessage("Team name must be 2-40 characters")
	}
	if _, err := GetTeamByOwnerId(ownerId); err == nil {
		return nil, ErrTeamAlreadyExists
	} else if !errors.Is(err, ErrTeamNotFound) {
		return nil, err
	}
	team := &Team{Name: name, OwnerId: ownerId, Status: TeamStatusActive}
	err := DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Create(team).Error; err != nil {
			if isDuplicateKeyError(err) {
				return ErrTeamAlreadyExists
			}
			return err
		}
		owner := &TeamMember{
			TeamId:   team.Id,
			UserId:   ownerId,
			Role:     TeamRoleOwner,
			Status:   TeamMemberStatusPendingActivation,
			JoinedAt: common.GetTimestamp(),
		}
		if err := tx.Create(owner).Error; err != nil {
			if isDuplicateKeyError(err) {
				return common.NewMessage("You already belong to a team")
			}
			return err
		}
		return tx.Create(&TeamQuotaAccount{TeamId: team.Id}).Error
	})
	if err != nil {
		return nil, err
	}
	return team, nil
}

// DissolveTeam removes every trace of the team (§4.8). Allowed only without a
// running subscription, without locked seats and without pending orders; the
// caller confirms add-on pack forfeiture.
func DissolveTeam(teamId int, operatorId int) error {
	team, err := GetTeamById(teamId)
	if err != nil {
		return err
	}
	if team.Status == TeamStatusDissolved {
		return common.NewMessage("Team is already dissolved")
	}
	if _, err := GetRunningTeamSubscriptionByTeamId(teamId); err == nil {
		return common.NewMessage("Team has a running subscription; cancel it before dissolution")
	}
	var lockedSeats int64
	if err := DB.Model(&TeamSeat{}).Where("team_id = ? AND status = ?", teamId, TeamSeatStatusLocked).Count(&lockedSeats).Error; err != nil {
		return err
	}
	if lockedSeats > 0 {
		return common.NewMessage("Team has locked seats; wait for the cycle to end")
	}
	var pendingOrders int64
	if err := DB.Model(&TeamOrder{}).Where("team_id = ? AND status = ?", teamId, TeamOrderStatusPending).Count(&pendingOrders).Error; err != nil {
		return err
	}
	if pendingOrders > 0 {
		return common.NewMessage("Team has unfinished orders")
	}

	err = DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Model(&TeamInvitation{}).
			Where("team_id = ? AND status = ?", teamId, TeamInvitationStatusPending).
			Updates(map[string]any{"status": TeamInvitationStatusRevoked, "responded_at": common.GetTimestamp()}).Error; err != nil {
			return err
		}
		if err := disableTeamTokensTx(tx, teamId); err != nil {
			return err
		}
		if err := tx.Where("team_id = ?", teamId).Delete(&TeamMember{}).Error; err != nil {
			return err
		}
		if err := tx.Where("team_id = ?", teamId).Delete(&TeamSeat{}).Error; err != nil {
			return err
		}
		if err := tx.Model(&TeamQuotaAccount{}).Where("team_id = ?", teamId).
			Updates(map[string]any{"pool_cycle_granted": 0, "pool_cycle_used": 0, "pool_addon_balance": 0}).Error; err != nil {
			return err
		}
		if err := tx.Model(&Team{}).Where("id = ?", teamId).
			Updates(map[string]any{"status": TeamStatusDissolved, "updated_at": common.GetTimestamp()}).Error; err != nil {
			return err
		}
		return InsertTeamAuditLogTx(tx, &TeamAuditLog{
			TeamId:  teamId,
			ActorId: operatorId,
			Action:  "team.dissolve",
		})
	})
	if err != nil {
		return err
	}
	purgeTeamRuntimeCacheByTeam(teamId)
	return nil
}

func purgeTeamRuntimeCacheByTeam(teamId int) {
	var members []*TeamMember
	if err := DB.Select("user_id").Where("team_id = ?", teamId).Find(&members).Error; err == nil {
		for _, m := range members {
			InvalidateTeamRuntimeCache(m.UserId)
		}
	}
}

// disableTeamTokensTx disables every enabled team key inside the caller's
// transaction and drops their Redis caches (§11.2: same-transaction disable).
func disableTeamTokensTx(tx *gorm.DB, teamId int) error {
	var tokens []*Token
	if err := tx.Where("team_id = ? AND status = ?", teamId, common.TokenStatusEnabled).Find(&tokens).Error; err != nil {
		return err
	}
	if len(tokens) == 0 {
		return nil
	}
	ids := make([]int, 0, len(tokens))
	for _, tk := range tokens {
		ids = append(ids, tk.Id)
	}
	if err := tx.Model(&Token{}).Where("id IN ?", ids).
		Update("status", common.TokenStatusDisabled).Error; err != nil {
		return err
	}
	// The fence lives in Redis, outside the transaction; raising it before the
	// commit lands is safe because no reader can re-publish the disabled row.
	for _, tk := range tokens {
		if err := invalidateTokenCacheForMutation(tk.Key); err != nil {
			common.SysError(common.LogText("failed to invalidate team token cache: %s", err.Error()))
		}
	}
	return nil
}

// ---------------------------------------------------------------------------
// Member activation / removal (§4.4, §4.6)
// ---------------------------------------------------------------------------

// calcSeatInitialGrant computes the prorated first grant of a seat:
// round(Q * (seat.end - now) / (seat.end - seat.start)), minimum 1 (§5.6).
func calcSeatInitialGrant(snapshot *TeamBenefitsSnapshot, seat *TeamSeat, now int64) int64 {
	quotaPerSeat := int64(0)
	if snapshot != nil {
		quotaPerSeat = snapshot.QuotaPerSeat
	}
	total := seat.EndTime - seat.StartTime
	remaining := seat.EndTime - now
	if quotaPerSeat <= 0 || total <= 0 || remaining <= 0 {
		return 1
	}
	if remaining > total {
		remaining = total
	}
	grant := int64(math.Round(float64(quotaPerSeat) * float64(remaining) / float64(total)))
	if grant < 1 {
		grant = 1
	}
	if grant > quotaPerSeat {
		grant = quotaPerSeat
	}
	return grant
}

// activateSeatForMemberTx assigns an available seat to a pending member,
// grants the prorated first quota and moves pool buckets in shared mode.
// The caller must hold seat and member rows locked where needed.
func activateSeatForMemberTx(tx *gorm.DB, runtime *TeamRuntime, member *TeamMember, seat *TeamSeat, now int64) error {
	grant := calcSeatInitialGrant(runtime.Snapshot, seat, now)
	seat.Status = TeamSeatStatusActive
	seat.MemberId = &member.Id
	seat.StartTime = now
	seat.CycleGranted = grant
	seat.AllocatedQuota = grant
	if err := tx.Save(seat).Error; err != nil {
		return err
	}
	member.Status = TeamMemberStatusActive
	member.ActivatedAt = now
	member.CycleStart = runtime.Subscription.CycleStart
	if err := tx.Save(member).Error; err != nil {
		return err
	}
	if runtime.Snapshot.SharedPoolEnabled {
		account, err := GetTeamQuotaAccountForUpdate(tx, runtime.Team.Id)
		if err != nil {
			return err
		}
		account.PoolCycleGranted += grant
		if err := tx.Save(account).Error; err != nil {
			return err
		}
		if err := tx.Create(&TeamQuotaLedger{
			TeamId:       runtime.Team.Id,
			Delta:        grant,
			BalanceAfter: account.PoolCycleGranted - account.PoolCycleUsed + account.PoolAddonBalance,
			Kind:         TeamLedgerKindGrant,
			SeatId:       seat.Id,
			MemberId:     member.Id,
			Note:         "seat activation (shared pool)",
		}).Error; err != nil {
			return err
		}
	} else if err := tx.Create(&TeamQuotaLedger{
		TeamId:       runtime.Team.Id,
		Delta:        grant,
		BalanceAfter: grant - seat.CycleUsed,
		Kind:         TeamLedgerKindGrant,
		SeatId:       seat.Id,
		MemberId:     member.Id,
		Note:         "seat activation",
	}).Error; err != nil {
		return err
	}
	return nil
}

// AssignSeatToMember activates a pending_activation member by allocating an
// available seat — used by approval with seat and by "activate now" after
// purchasing seats (§4.3, §4.5).
func AssignSeatToMember(teamId int, memberId int, seatId int, operatorId int) error {
	runtime, err := GetTeamRuntimeById(teamId)
	if err != nil {
		return err
	}
	if runtime.Subscription == nil || runtime.Subscription.Status != TeamSubscriptionStatusActive {
		return common.NewMessage("Team subscription is not active")
	}
	now := common.GetTimestamp()
	err = DB.Transaction(func(tx *gorm.DB) error {
		member, err := lockTeamMemberTx(tx, teamId, memberId)
		if err != nil {
			return err
		}
		if member.Status != TeamMemberStatusPendingActivation {
			return common.NewMessage("Team member is not pending activation")
		}
		seat, err := GetTeamSeatForUpdate(tx, teamId, seatId)
		if err != nil {
			return err
		}
		if seat.Status != TeamSeatStatusAvailable {
			return common.NewMessage("Team seat is unavailable")
		}
		return activateSeatForMemberTx(tx, runtime, member, seat, now)
	})
	if err != nil {
		return err
	}
	InvalidateTeamRuntimeCache(memberUserId(teamId, memberId))
	InsertTeamAuditLog(&TeamAuditLog{
		TeamId: teamId, ActorId: operatorId, Action: "member.activate",
		TargetType: "member", TargetId: memberId,
		Detail: strconv.Itoa(seatId),
	})
	return nil
}

func lockTeamMemberTx(tx *gorm.DB, teamId int, memberId int) (*TeamMember, error) {
	var member TeamMember
	if err := lockForUpdate(tx).First(&member, "id = ? and team_id = ?", memberId, teamId).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, ErrTeamMemberNotFound
		}
		return nil, err
	}
	return &member, nil
}

func memberUserId(teamId int, memberId int) int {
	var member TeamMember
	if err := DB.Select("user_id").First(&member, "id = ? and team_id = ?", memberId, teamId).Error; err != nil {
		return 0
	}
	return member.UserId
}

// GetTeamRuntimeById loads the runtime for the team owner (or admins acting
// by team id) without going through a member lookup.
func GetTeamRuntimeById(teamId int) (*TeamRuntime, error) {
	team, err := GetTeamById(teamId)
	if err != nil {
		return nil, err
	}
	runtime := &TeamRuntime{Team: team}
	if sub, subErr := GetRunningTeamSubscriptionByTeamId(teamId); subErr == nil {
		runtime.Subscription = sub
		if snapshot, snapErr := ParseTeamBenefitsSnapshot(sub.BenefitsSnapshot); snapErr == nil {
			runtime.Snapshot = snapshot
		}
	}
	return runtime, nil
}

// poolBaseExhausted reports whether the shared pool's base quota is used up;
// exhausted pools keep removed members' seats locked until the cycle ends
// (§4.6 item 4, §16 item 2).
func poolBaseExhausted(account *TeamQuotaAccount) bool {
	return account.PoolCycleGranted > 0 && account.PoolCycleUsed >= account.PoolCycleGranted
}

// releaseSeatForRemovedMemberTx applies the seat release rules (§4.6) and
// returns whether the seat was locked.
func releaseSeatForRemovedMemberTx(tx *gorm.DB, runtime *TeamRuntime, seat *TeamSeat, member *TeamMember) (bool, error) {
	threshold := int64(0)
	if runtime.Snapshot != nil {
		threshold = runtime.Snapshot.ReleaseThreshold
	}
	used := member.CycleBaseUsed + member.CycleAddonUsed
	standardTokens := StandardTokensFromQuota(used)

	lockSeat := false
	lockReason := ""
	if threshold > 0 && standardTokens > threshold {
		lockSeat = true
		lockReason = TeamSeatLockedReasonThreshold
	} else if runtime.Snapshot != nil && runtime.Snapshot.SharedPoolEnabled {
		account, err := GetTeamQuotaAccountForUpdate(tx, runtime.Team.Id)
		if err != nil {
			return false, err
		}
		if poolBaseExhausted(account) {
			lockSeat = true
			lockReason = TeamSeatLockedReasonPoolExhausted
		}
	}

	if lockSeat {
		seat.Status = TeamSeatStatusLocked
		seat.LockedReason = lockReason
		seat.MemberId = nil
		seat.InvitationId = 0
	} else {
		// Independent mode keeps remaining base/addon balance on the seat for
		// the next member; pool mode keeps nothing (quota already pooled).
		seat.Status = TeamSeatStatusAvailable
		seat.MemberId = nil
		seat.InvitationId = 0
	}
	if err := tx.Save(seat).Error; err != nil {
		return false, err
	}
	return lockSeat, nil
}

// RemoveTeamMember removes a member, applies the seat release rules and
// disables their team keys (§4.6). It returns whether the seat was locked.
// Owners cannot be removed; the owner removing themselves must dissolve
// instead.
func RemoveTeamMember(teamId int, memberId int, operatorId int) (bool, error) {
	runtime, err := GetTeamRuntimeById(teamId)
	if err != nil {
		return false, err
	}
	var targetUserId int
	var seatLocked bool
	// Locate the seat outside the transaction: the in-memory single-connection
	// test database deadlocks when the global DB is read inside an open
	// transaction. The seat row is re-locked inside the transaction below.
	seatId := 0
	if seat, seatErr := GetTeamSeatByMember(teamId, memberId); seatErr == nil && seat.Status == TeamSeatStatusActive {
		seatId = seat.Id
	}
	err = DB.Transaction(func(tx *gorm.DB) error {
		member, err := lockTeamMemberTx(tx, teamId, memberId)
		if err != nil {
			return err
		}
		if member.Role == TeamRoleOwner {
			return common.NewMessage("The team owner cannot be removed")
		}
		targetUserId = member.UserId
		if seatId > 0 {
			seat, err := GetTeamSeatForUpdate(tx, teamId, seatId)
			if err != nil {
				return err
			}
			locked, err := releaseSeatForRemovedMemberTx(tx, runtime, seat, member)
			if err != nil {
				return err
			}
			seatLocked = locked
		}
		if err := tx.Delete(member).Error; err != nil {
			return err
		}
		if err := disableTeamTokensTx(tx, teamId); err != nil {
			return err
		}
		return InsertTeamAuditLogTx(tx, &TeamAuditLog{
			TeamId: teamId, ActorId: operatorId, Action: "member.remove",
			TargetType: "member", TargetId: memberId,
		})
	})
	if err != nil {
		return false, err
	}
	if targetUserId > 0 {
		InvalidateTeamRuntimeCache(targetUserId)
	} else {
		purgeTeamRuntimeCacheByTeam(teamId)
	}
	return seatLocked, nil
}

// LeaveTeam lets a member quit; owners must dissolve instead (§9.2).
func LeaveTeam(teamId int, userId int) error {
	member, err := GetTeamMemberByUserId(userId)
	if err != nil {
		return err
	}
	if member.TeamId != teamId {
		return ErrTeamMemberNotFound
	}
	if member.Role == TeamRoleOwner {
		return ErrTeamOwnerCannotLeave
	}
	_, err = RemoveTeamMember(teamId, member.Id, userId)
	return err
}

// ExpireDueTeamSubscriptions moves subscriptions past end_time from active to
// grace and marks their teams grace (§4.5). Returns affected teams.
func ExpireDueTeamSubscriptions(limit int) (int, error) {
	if limit <= 0 {
		limit = 300
	}
	now := common.GetTimestamp()
	var subs []*TeamSubscription
	if err := DB.Where("status = ? AND end_time > 0 AND end_time < ?", TeamSubscriptionStatusActive, now).
		Limit(limit).Find(&subs).Error; err != nil {
		return 0, err
	}
	changed := 0
	for _, sub := range subs {
		err := DB.Transaction(func(tx *gorm.DB) error {
			if err := tx.Model(&TeamSubscription{}).Where("id = ? AND status = ?", sub.Id, TeamSubscriptionStatusActive).
				Updates(map[string]any{"status": TeamSubscriptionStatusGrace, "updated_at": now}).Error; err != nil {
				return err
			}
			return tx.Model(&Team{}).Where("id = ? AND status = ?", sub.TeamId, TeamStatusActive).
				Update("status", TeamStatusGrace).Error
		})
		if err != nil {
			return changed, err
		}
		changed++
	}
	return changed, nil
}

// FreezeDueTeamSubscriptions expires subscriptions whose grace window passed,
// freezes their teams, releases active seats and suspends members (§4.5).
// Unactivated seat refunds are settled by the purchase module (§4.7).
func FreezeDueTeamSubscriptions(limit int) error {
	if limit <= 0 {
		limit = 300
	}
	now := common.GetTimestamp()
	graceEnd := now - TeamGraceDays*24*3600
	var subs []*TeamSubscription
	if err := DB.Where("status = ? AND end_time > 0 AND end_time < ?", TeamSubscriptionStatusGrace, graceEnd).
		Limit(limit).Find(&subs).Error; err != nil {
		return err
	}
	for _, sub := range subs {
		err := DB.Transaction(func(tx *gorm.DB) error {
			if err := disableTeamTokensTx(tx, sub.TeamId); err != nil {
				return err
			}
			if err := tx.Model(&TeamSeat{}).
				Where("team_id = ? AND status = ?", sub.TeamId, TeamSeatStatusActive).
				Updates(map[string]any{"status": TeamSeatStatusExpired, "member_id": nil}).Error; err != nil {
				return err
			}
			if err := tx.Model(&TeamMember{}).
				Where("team_id = ? AND status = ?", sub.TeamId, TeamMemberStatusActive).
				Update("status", TeamMemberStatusSuspended).Error; err != nil {
				return err
			}
			if err := tx.Model(&TeamSubscription{}).Where("id = ? AND status = ?", sub.Id, TeamSubscriptionStatusGrace).
				Update("status", TeamSubscriptionStatusExpired).Error; err != nil {
				return err
			}
			return tx.Model(&Team{}).Where("id = ? AND status = ?", sub.TeamId, TeamStatusGrace).
				Update("status", TeamStatusFrozen).Error
		})
		if err != nil {
			return err
		}
	}
	if len(subs) > 0 {
		purgeTeamRuntimeCacheAll()
	}
	return nil
}

func purgeTeamRuntimeCacheAll() {
	_ = getTeamRuntimeCache().Purge()
}

// PurgeTeamRuntimeCacheByTeam exposes the runtime-cache purge for callers
// outside the model package (admin operations).
func PurgeTeamRuntimeCacheByTeam(teamId int) {
	purgeTeamRuntimeCacheByTeam(teamId)
}

// AdminInvalidateTeamSubscription cancels the running subscription and
// freezes the team: keys disabled, active seats released, members suspended
// (§9.3 作废订阅).
func AdminInvalidateTeamSubscription(teamId int) error {
	if _, err := GetTeamById(teamId); err != nil {
		return err
	}
	err := DB.Transaction(func(tx *gorm.DB) error {
		if err := disableTeamTokensTx(tx, teamId); err != nil {
			return err
		}
		if err := tx.Model(&TeamSeat{}).
			Where("team_id = ? AND status = ?", teamId, TeamSeatStatusActive).
			Updates(map[string]any{"status": TeamSeatStatusExpired, "member_id": nil}).Error; err != nil {
			return err
		}
		if err := tx.Model(&TeamMember{}).
			Where("team_id = ? AND status = ?", teamId, TeamMemberStatusActive).
			Update("status", TeamMemberStatusSuspended).Error; err != nil {
			return err
		}
		if err := tx.Model(&TeamSubscription{}).
			Where("team_id = ? AND status IN ?", teamId,
				[]string{TeamSubscriptionStatusActive, TeamSubscriptionStatusGrace}).
			Update("status", TeamSubscriptionStatusCancelled).Error; err != nil {
			return err
		}
		return tx.Model(&Team{}).Where("id = ? AND status IN ?", teamId,
			[]string{TeamStatusActive, TeamStatusGrace}).
			Update("status", TeamStatusFrozen).Error
	})
	if err != nil {
		return err
	}
	purgeTeamRuntimeCacheByTeam(teamId)
	return nil
}
