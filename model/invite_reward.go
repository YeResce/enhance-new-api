package model

import (
	"context"
	"encoding/hex"
	"errors"
	"math"
	"net/netip"
	"slices"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"gorm.io/gorm"
)

const (
	InviteRewardPending         = "pending"
	InviteRewardQualified       = "qualified"
	InviteRewardGranted         = "granted"
	InviteRewardRevoked         = "revoked"
	SystemTaskTypeInviteRewards = "invite_rewards"
)

// InviteReward is created with the new account, never backfilled for existing users.
// The unique invitee index also makes retries and concurrent payments idempotent.
type InviteReward struct {
	ID             int    `json:"id"`
	InviterID      int    `json:"inviter_id" gorm:"not null;index"`
	InviteeID      int    `json:"invitee_id" gorm:"not null;uniqueIndex"`
	Status         string `json:"status" gorm:"type:varchar(16);not null;index:idx_invite_reward_due,priority:1"`
	Reason         string `json:"reason" gorm:"type:varchar(64)"`
	Quota          int    `json:"quota" gorm:"type:bigint;not null;default:0"`
	InviteeQuota   int    `json:"invitee_quota" gorm:"type:bigint;not null;default:0"`
	TopUpID        int    `json:"top_up_id" gorm:"index"`
	RiskScore      int    `json:"risk_score"`
	CreatedAt      int64  `json:"created_at" gorm:"autoCreateTime"`
	QualifiedAt    int64  `json:"qualified_at"`
	ReleaseAt      int64  `json:"release_at" gorm:"index:idx_invite_reward_due,priority:2"`
	GrantedAt      int64  `json:"granted_at" gorm:"index"`
	RevokedAt      int64  `json:"revoked_at"`
	RegistrationIP string `json:"registration_ip" gorm:"type:varchar(64)"`
	IPPrefix       string `json:"ip_prefix" gorm:"type:varchar(64);index"`
	Fingerprint    string `json:"fingerprint" gorm:"type:varchar(64);index"`
	UserAgent      string `json:"user_agent" gorm:"type:varchar(512)"`
	AuditTrail     string `json:"audit_trail" gorm:"type:text"`
}

type inviteRewardEvent struct {
	Status string `json:"status"`
	Reason string `json:"reason,omitempty"`
	Time   int64  `json:"time"`
}

// SetRegistrationContext accepts only a bounded digest from the client. It is a
// risk signal, never proof of identity. IP and UA come from the server request.
func (user *User) SetRegistrationContext(ip, ua, fingerprint string) {
	user.RegistrationIP, user.DeviceFingerprint = "", ""
	if addr, err := netip.ParseAddr(ip); err == nil {
		user.RegistrationIP = addr.Unmap().String()
	}
	uaRunes := []rune(ua)
	user.RegistrationUA = string(uaRunes[:min(len(uaRunes), 512)])
	if len(fingerprint) != 64 {
		return
	}
	if digest, err := hex.DecodeString(fingerprint); err == nil && len(digest) == 32 {
		user.DeviceFingerprint = strings.ToLower(fingerprint)
	}
}

func invitationIPPrefix(ip string) string {
	addr, err := netip.ParseAddr(ip)
	if err != nil {
		return ""
	}
	addr = addr.Unmap()
	bits := 64
	if addr.Is4() {
		bits = 24
	}
	return netip.PrefixFrom(addr, bits).Masked().String()
}

func invitationEmail(email string) string {
	email = NormalizeEmail(email)
	local, domain, ok := strings.Cut(email, "@")
	if !ok {
		return email
	}
	// Gmail aliases always identify the same mailbox, even if alias restrictions
	// for registration are disabled. Other domains retain their own semantics.
	if domain == "gmail.com" || domain == "googlemail.com" {
		local, _, _ = strings.Cut(local, "+")
		local = strings.ReplaceAll(local, ".", "")
		domain = "gmail.com"
	}
	return local + "@" + domain
}

func createInviteReward(tx *gorm.DB, user *User) error {
	if user.InviterId <= 0 {
		return nil
	}
	var inviter User
	if err := lockForUpdate(tx).First(&inviter, user.InviterId).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil
		}
		return err
	}
	if err := tx.Model(&inviter).UpdateColumn("aff_count", gorm.Expr("aff_count + 1")).Error; err != nil {
		return err
	}
	reward := InviteReward{
		InviterID: inviter.Id, InviteeID: user.Id, Status: InviteRewardPending,
		RegistrationIP: user.RegistrationIP, IPPrefix: invitationIPPrefix(user.RegistrationIP),
		Fingerprint: user.DeviceFingerprint, UserAgent: user.RegistrationUA,
		RiskScore: user.RegistrationRiskScore,
	}
	if user.InviteEligibility == RegistrationIneligible {
		reward.Status, reward.Reason, reward.RevokedAt = InviteRewardRevoked, "registration_risk", common.GetTimestamp()
	}
	if !operation_setting.GetInviteRewardSetting().Enabled {
		reward.Status, reward.Reason = InviteRewardRevoked, "disabled"
		reward.RevokedAt = common.GetTimestamp()
	}
	if err := tx.Create(&reward).Error; err != nil {
		return err
	}
	return transitionInviteReward(tx, &reward, reward.Status, reward.Reason, common.GetTimestamp())
}

// Participant rows serialize qualification, cap checks, transfer, and revocation.
// Always lock in ID order to avoid reciprocal invitations taking opposite locks.
func lockInviteRewardUsers(tx *gorm.DB, inviterID, inviteeID int) (*User, *User, error) {
	ids := []int{inviteeID}
	if inviterID > 0 && inviterID != inviteeID {
		ids = append(ids, inviterID)
	}
	slices.Sort(ids)
	var users []User
	if err := lockForUpdate(tx).Where("id IN ?", ids).Order("id").Find(&users).Error; err != nil {
		return nil, nil, err
	}
	var inviter, invitee *User
	for i := range users {
		if users[i].Id == inviterID {
			inviter = &users[i]
		}
		if users[i].Id == inviteeID {
			invitee = &users[i]
		}
	}
	if invitee == nil {
		return inviter, nil, gorm.ErrRecordNotFound
	}
	return inviter, invitee, nil
}

func transitionInviteReward(tx *gorm.DB, reward *InviteReward, status, reason string, now int64) error {
	var events []inviteRewardEvent
	if reward.AuditTrail != "" {
		if err := common.UnmarshalJsonStr(reward.AuditTrail, &events); err != nil {
			return err
		}
	}
	events = append(events, inviteRewardEvent{Status: status, Reason: reason, Time: now})
	data, err := common.Marshal(events)
	if err != nil {
		return err
	}
	reward.Status, reward.Reason, reward.AuditTrail = status, reason, string(data)
	if status == InviteRewardQualified {
		reward.QualifiedAt = now
	}
	if status == InviteRewardGranted {
		reward.GrantedAt = now
	}
	if status == InviteRewardRevoked {
		reward.RevokedAt = now
	}
	if err := tx.Save(reward).Error; err != nil {
		return err
	}
	return tx.Create(&RegistrationAbuseEvent{
		Action: "reward_" + status, Outcome: status, Reason: reason, UserID: reward.InviteeID,
		InviterID: reward.InviterID, RewardID: reward.ID, IP: reward.RegistrationIP,
		IPPrefix: reward.IPPrefix, Fingerprint: reward.Fingerprint, UserAgent: reward.UserAgent, RiskScore: reward.RiskScore, CreatedAt: now,
	}).Error
}

func invitationRisk(tx *gorm.DB, inviter, invitee *User) (bool, int, error) {
	if inviter.Id == invitee.Id {
		return true, 0, nil
	}
	if inviter.DeviceFingerprint != "" && inviter.DeviceFingerprint == invitee.DeviceFingerprint {
		return true, 0, nil
	}
	if inviter.Email != "" && invitee.Email != "" && invitationEmail(inviter.Email) == invitationEmail(invitee.Email) {
		return true, 0, nil
	}
	// The host currently has no verified payer identity. Stripe customer IDs
	// and checkout email addresses must not be treated as payment account proof.
	score := 0
	prefixes := make(map[int][]string, 2)
	for _, user := range []*User{inviter, invitee} {
		prefixes[user.Id] = append(prefixes[user.Id], invitationIPPrefix(user.RegistrationIP))
		var session UserSession
		err := tx.Select("ip").Where("user_id = ?", user.Id).Order("created_at desc").Order("sid desc").First(&session).Error
		if err != nil && !errors.Is(err, gorm.ErrRecordNotFound) {
			return false, 0, err
		}
		prefixes[user.Id] = append(prefixes[user.Id], invitationIPPrefix(session.IP))
	}
	for _, prefix := range prefixes[inviter.Id] {
		if prefix != "" && slices.Contains(prefixes[invitee.Id], prefix) {
			score++
			break
		}
	}
	_, inviterDomain, _ := strings.Cut(invitationEmail(inviter.Email), "@")
	_, inviteeDomain, _ := strings.Cut(invitationEmail(invitee.Email), "@")
	if inviterDomain != "" && inviterDomain == inviteeDomain {
		public := false
		for domain := range strings.SplitSeq(operation_setting.GetInviteRewardSetting().PublicEmailDomains, ",") {
			if strings.EqualFold(strings.TrimSpace(domain), inviterDomain) {
				public = true
				break
			}
		}
		if !public {
			score++
		}
	}
	return false, score, nil
}

// completeTopUpCredit is the common completion boundary for every payment
// provider and administrative order completion. Only verified callbacks may
// qualify rewards. Redemption codes deliberately use creditTopUpQuota directly.
func completeTopUpCredit(tx *gorm.DB, topUp *TopUp, creditedQuota *int, updates map[string]any, verifiedPayment bool) error {
	var snapshot User
	if err := tx.Select("id", "inviter_id").First(&snapshot, topUp.UserId).Error; err != nil {
		return err
	}
	inviter, user, err := lockInviteRewardUsers(tx, snapshot.InviterId, topUp.UserId)
	if err != nil {
		return err
	}
	paidQuota := *creditedQuota
	if _, err := topUpQuotaMaxCurrent(paidQuota); err != nil {
		return err
	}
	offset := min(paidQuota, user.AffDebt)
	netQuota := paidQuota - offset
	if user.Quota > common.MaxWalletQuota-netQuota {
		return ErrTopUpQuotaLimitExceeded
	}
	if updates == nil {
		updates = make(map[string]any)
	}
	updates["aff_debt"] = user.AffDebt - offset
	if netQuota > 0 {
		if err := creditTopUpQuota(tx, user.Id, netQuota, updates); err != nil {
			return err
		}
	} else if err := tx.Model(user).Updates(updates).Error; err != nil {
		return err
	}
	if err := qualifyInviteReward(tx, topUp, inviter, user, paidQuota, verifiedPayment); err != nil {
		return err
	}
	*creditedQuota = netQuota
	return nil
}

func qualifyInviteReward(tx *gorm.DB, topUp *TopUp, inviter, invitee *User, paidQuota int, verified bool) error {
	if invitee.InviterId <= 0 {
		return nil
	}
	var reward InviteReward
	err := lockForUpdate(tx).Where("invitee_id = ?", invitee.Id).First(&reward).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil
	}
	if err != nil || reward.Status != InviteRewardPending {
		return err
	}
	if !verified {
		return nil
	}
	reward.TopUpID = topUp.Id
	cfg := operation_setting.GetInviteRewardSetting()
	reason := ""
	switch {
	case !cfg.Enabled || !operation_setting.IsPaymentComplianceConfirmed():
		reason = "disabled"
	case inviter == nil || inviter.Status != common.UserStatusEnabled || invitee.Status != common.UserStatusEnabled:
		reason = "account_disabled"
	case topUp.PaymentProvider == PaymentProviderBalance || topUp.Money <= 0 || math.IsNaN(topUp.Money) || math.IsInf(topUp.Money, 0):
		reason = "not_paid"
	case invitee.InviteEligibility == RegistrationIneligible || inviter.InviteEligibility == RegistrationIneligible:
		reason = "registration_risk"
	case paidQuota < cfg.MinimumTopUpQuota:
		reason = "below_minimum"
	}
	if reason == "" && cfg.CheckSelfInvite {
		self, score, err := invitationRisk(tx, inviter, invitee)
		if err != nil {
			return err
		}
		reward.RiskScore = score
		if self || score >= cfg.RiskThreshold {
			reason = "self_invite"
		}
	}
	if reason != "" {
		return transitionInviteReward(tx, &reward, InviteRewardRevoked, reason, common.GetTimestamp())
	}
	// Snapshot configured amounts and the holding period; later setting changes
	// cannot change a reward that has already qualified.
	if common.QuotaForInviter < 0 || common.QuotaForInviter > common.MaxWalletQuota || common.QuotaForInvitee < 0 || common.QuotaForInvitee > common.MaxWalletQuota {
		return transitionInviteReward(tx, &reward, InviteRewardRevoked, "invalid_reward", common.GetTimestamp())
	}
	reward.Quota, reward.InviteeQuota = common.QuotaForInviter, common.QuotaForInvitee
	if reward.Quota == 0 && reward.InviteeQuota == 0 {
		return transitionInviteReward(tx, &reward, InviteRewardRevoked, "disabled", common.GetTimestamp())
	}
	reward.ReleaseAt = common.GetTimestamp() + int64(cfg.HoldDays)*86400
	return transitionInviteReward(tx, &reward, InviteRewardQualified, "", common.GetTimestamp())
}

// ProcessInviteRewards is bounded and safe across workers. Holding rewards are
// checked for disabled accounts and invalidated orders even before release.
func ProcessInviteRewards(ctx context.Context, now int64) (int, error) {
	processed, cursor := 0, 0
	var runErr error
	for {
		var rewards []InviteReward
		if err := DB.WithContext(ctx).Where("status = ? AND id > ?", InviteRewardQualified, cursor).Order("id").Limit(500).Find(&rewards).Error; err != nil {
			return processed, err
		}
		if len(rewards) == 0 {
			return processed, runErr
		}
		cursor = rewards[len(rewards)-1].ID
		for _, snapshot := range rewards {
			var inviteeCredit int
			err := DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
				inviter, invitee, err := lockInviteRewardUsers(tx, snapshot.InviterID, snapshot.InviteeID)
				if errors.Is(err, gorm.ErrRecordNotFound) {
					return revokeInviteReward(tx, snapshot.ID, "account_deleted", now)
				}
				if err != nil {
					return err
				}
				var reward InviteReward
				if err := lockForUpdate(tx).First(&reward, snapshot.ID).Error; err != nil {
					return err
				}
				if reward.Status != InviteRewardQualified {
					return nil
				}
				var topUp TopUp
				orderErr := tx.First(&topUp, reward.TopUpID).Error
				if orderErr != nil && !errors.Is(orderErr, gorm.ErrRecordNotFound) {
					return orderErr
				}
				reason := ""
				if inviter == nil || inviter.Status != common.UserStatusEnabled || invitee.Status != common.UserStatusEnabled {
					reason = "account_disabled"
				}
				if orderErr != nil || topUp.Status != common.TopUpStatusSuccess {
					reason = "order_invalidated"
				}
				if inviter != nil && (inviter.InviteEligibility == RegistrationIneligible || invitee.InviteEligibility == RegistrationIneligible) {
					reason = "registration_risk"
				}
				cfg := operation_setting.GetInviteRewardSetting()
				if reason == "" && cfg.CheckSelfInvite {
					self, score, err := invitationRisk(tx, inviter, invitee)
					if err != nil {
						return err
					}
					reward.RiskScore = score
					if self || score >= cfg.RiskThreshold {
						reason = "self_invite"
					}
				}
				if reason != "" {
					return transitionInviteReward(tx, &reward, InviteRewardRevoked, reason, now)
				}
				if now < reward.ReleaseAt || !cfg.Enabled || !operation_setting.IsPaymentComplianceConfirmed() {
					return nil
				}
				dayStart := now - now%86400 // UTC calendar day, stable across instances.
				var totals struct {
					Total int64
					Daily int64
				}
				if err := tx.Model(&InviteReward{}).
					Select("COALESCE(SUM(quota), 0) AS total, COALESCE(SUM(CASE WHEN granted_at >= ? AND granted_at < ? THEN 1 ELSE 0 END), 0) AS daily", dayStart, dayStart+86400).
					Where("inviter_id = ? AND granted_at > 0", inviter.Id).Scan(&totals).Error; err != nil {
					return err
				}
				if cfg.DailyLimit > 0 && totals.Daily >= int64(cfg.DailyLimit) {
					reason = "daily_limit"
				}
				if cfg.LifetimeQuotaLimit > 0 && totals.Total > int64(cfg.LifetimeQuotaLimit)-int64(reward.Quota) {
					reason = "lifetime_limit"
				}
				if reason != "" {
					return transitionInviteReward(tx, &reward, InviteRewardRevoked, reason, now)
				}
				offset := min(inviter.AffDebt, reward.Quota)
				affCredit := reward.Quota - offset
				if inviter.AffQuota > common.MaxWalletQuota-affCredit || inviter.AffHistoryQuota > common.MaxWalletQuota-reward.Quota {
					return ErrWalletQuotaLimitExceeded
				}
				if err := tx.Model(inviter).Updates(map[string]any{
					"aff_quota": inviter.AffQuota + affCredit, "aff_debt": inviter.AffDebt - offset,
					"aff_history": inviter.AffHistoryQuota + reward.Quota,
				}).Error; err != nil {
					return err
				}
				inviteeCredit = reward.InviteeQuota - min(invitee.AffDebt, reward.InviteeQuota)
				if invitee.Quota > common.MaxWalletQuota-inviteeCredit {
					return ErrWalletQuotaLimitExceeded
				}
				if err := tx.Model(invitee).Updates(map[string]any{"quota": gorm.Expr("quota + ?", inviteeCredit), "aff_debt": max(0, invitee.AffDebt-reward.InviteeQuota)}).Error; err != nil {
					return err
				}
				return transitionInviteReward(tx, &reward, InviteRewardGranted, "", now)
			})
			if err != nil {
				if ctx.Err() != nil {
					return processed, ctx.Err()
				}
				if runErr == nil {
					runErr = err
				}
				common.SysError(common.LogText("invitation reward settlement failed: reward_id=%d error=%s", snapshot.ID, err.Error()))
				continue
			}
			syncCreditUserQuotaCache(snapshot.InviteeID, inviteeCredit, "invitation first top-up bonus")
			processed++
		}
	}
}

// RevokeInviteReward handles fraud decisions and verified refunds. Repeating a
// request has no financial effect. The audit reason is a bounded server enum.
func RevokeInviteReward(id int, reason string) error {
	if id <= 0 || !slices.Contains([]string{"fraud", "refund", "admin"}, reason) {
		return common.NewMessage("Invalid parameters")
	}
	var reward InviteReward
	if err := DB.First(&reward, id).Error; err != nil {
		return err
	}
	if err := DB.Transaction(func(tx *gorm.DB) error {
		_, _, err := lockInviteRewardUsers(tx, reward.InviterID, reward.InviteeID)
		if err != nil && !errors.Is(err, gorm.ErrRecordNotFound) {
			return err
		}
		return revokeInviteReward(tx, id, reason, common.GetTimestamp())
	}); err != nil {
		return err
	}
	for _, userID := range []int{reward.InviterID, reward.InviteeID} {
		var user User
		if err := DB.First(&user, userID).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				continue
			}
			return err
		}
		if user.Status == common.UserStatusDisabled {
			if err := PublishUserAuthCache(userID); err != nil {
				return err
			}
			if _, err := RevokeAllUserSessions(userID, "invitation_debt"); err != nil {
				return err
			}
		}
	}
	return nil
}

func revokeInviteReward(tx *gorm.DB, id int, reason string, now int64) error {
	var reward InviteReward
	if err := lockForUpdate(tx).First(&reward, id).Error; err != nil {
		return err
	}
	if reward.Status == InviteRewardRevoked {
		return nil
	}
	if reward.Status == InviteRewardGranted {
		for _, credit := range []struct {
			userID, quota int
			invitation    bool
		}{
			{reward.InviterID, reward.Quota, true}, {reward.InviteeID, reward.InviteeQuota, false},
		} {
			var user User
			if err := lockForUpdate(tx).Unscoped().First(&user, credit.userID).Error; err != nil {
				if errors.Is(err, gorm.ErrRecordNotFound) {
					continue
				}
				return err
			}
			// Invitee bonuses have already entered the wallet; recover them through
			// debt rather than racing the relay's wallet reservation cache.
			deduct := 0
			if credit.invitation {
				deduct = min(user.AffQuota, credit.quota)
			}
			debt := credit.quota - deduct
			if user.AffDebt > common.MaxWalletQuota-debt {
				return ErrWalletQuotaLimitExceeded
			}
			fields := map[string]any{"aff_quota": user.AffQuota - deduct, "aff_debt": user.AffDebt + debt}
			threshold := operation_setting.GetInviteRewardSetting().FreezeDebtThreshold
			if threshold > 0 && user.AffDebt+debt > threshold {
				fields["status"] = common.UserStatusDisabled
				version, err := IncrementUserAuthVersionWithTx(tx, user.Id)
				if err != nil {
					return err
				}
				fields["auth_version"] = version
			}
			if err := tx.Unscoped().Model(&user).Updates(fields).Error; err != nil {
				return err
			}
		}
	}
	return transitionInviteReward(tx, &reward, InviteRewardRevoked, reason, now)
}
