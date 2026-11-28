package model

import (
	"context"
	"encoding/hex"
	"errors"
	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"golang.org/x/net/idna"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"net/netip"
	"slices"
	"strings"
)

const (
	RegistrationEligible   = 1
	RegistrationIneligible = 2
)

// RegistrationAbuseEvent contains only selected, bounded metadata. EmailHash is
// a server HMAC for timing/correlation; codes, passwords and bearer tokens never enter this table.
type RegistrationAbuseEvent struct {
	ID              int    `json:"id"`
	Action          string `json:"action" gorm:"type:varchar(32);index:idx_registration_action_time,priority:1"`
	Outcome         string `json:"outcome" gorm:"type:varchar(32)"`
	Reason          string `json:"reason" gorm:"type:varchar(64)"`
	UserID          int    `json:"user_id" gorm:"index"`
	InviterID       int    `json:"inviter_id" gorm:"index"`
	RewardID        int    `json:"reward_id" gorm:"index"`
	IP              string `json:"ip" gorm:"type:varchar(64)"`
	IPPrefix        string `json:"ip_prefix" gorm:"type:varchar(64);index:idx_registration_prefix_time,priority:1"`
	Fingerprint     string `json:"fingerprint" gorm:"type:varchar(64);index:idx_registration_device_time,priority:1"`
	UserAgent       string `json:"user_agent" gorm:"type:varchar(512)"`
	EmailDomain     string `json:"email_domain" gorm:"type:varchar(255)"`
	EmailHash       string `json:"-" gorm:"type:varchar(64);index:idx_registration_email_time,priority:1"`
	HoneypotPreview string `json:"honeypot_preview,omitempty" gorm:"type:varchar(128)"`
	RiskScore       int    `json:"risk_score"`
	CreatedAt       int64  `json:"created_at" gorm:"autoCreateTime;index:idx_registration_action_time,priority:2;index:idx_registration_prefix_time,priority:2;index:idx_registration_device_time,priority:2;index:idx_registration_email_time,priority:2;index"`
}

type RegistrationAbuseBlock struct {
	ID        int    `json:"id"`
	Kind      string `json:"kind" gorm:"type:varchar(16);not null;uniqueIndex:idx_registration_block,priority:1"`
	Value     string `json:"value" gorm:"type:varchar(255);not null;uniqueIndex:idx_registration_block,priority:2"`
	State     string `json:"state" gorm:"type:varchar(16);not null;index"`
	Hits      int    `json:"hits"`
	CreatedAt int64  `json:"created_at" gorm:"autoCreateTime"`
	UpdatedAt int64  `json:"updated_at" gorm:"autoUpdateTime"`
}

type RegistrationAbuseFilter struct {
	InviterID   int
	Status      string
	Fingerprint string
	IPPrefix    string
	Action      string
}

func NewRegistrationAbuseEvent(action, ip, ua, email, fingerprint string) RegistrationAbuseEvent {
	var user User
	user.SetRegistrationContext(ip, ua, fingerprint)
	_, domain, _ := strings.Cut(NormalizeEmail(email), "@")
	return RegistrationAbuseEvent{Action: action, IP: user.RegistrationIP, IPPrefix: invitationIPPrefix(user.RegistrationIP), Fingerprint: user.DeviceFingerprint, UserAgent: user.RegistrationUA, EmailDomain: NormalizeRegistrationDomain(domain), EmailHash: RegistrationEmailHash(email)}
}

// RegistrationMailboxLock serializes alias eligibility decisions across instances.
// It contains a keyed digest only and remains valid when audit history expires.
type RegistrationMailboxLock struct {
	EmailHash string `gorm:"type:varchar(64);primaryKey"`
}

func withRegistrationEmailLock(tx *gorm.DB, user *User, fn func(*gorm.DB) error) error {
	email := NormalizeEmail(user.Email)
	if err := lockNormalizedEmail(tx, email); err != nil {
		return err
	}
	cfg := operation_setting.GetRegistrationAbuseSetting()
	if cfg.Enabled && cfg.NormalizeEmailAliases && email != "" && user.InviteEligibility != 0 {
		row := RegistrationMailboxLock{EmailHash: RegistrationEmailHash(email)}
		if err := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&row).Error; err != nil {
			return err
		}
		if err := lockForUpdate(tx).Where("email_hash = ?", row.EmailHash).First(&row).Error; err != nil {
			return err
		}
	}
	return fn(tx)
}

func RegistrationEmailHash(email string) string {
	if email = invitationEmail(email); email == "" {
		return ""
	}
	return common.GenerateHMACWithKey([]byte("registration-email-v1:"+common.SessionSecret), email)
}

func NormalizeRegistrationDomain(domain string) string {
	domain = strings.ToLower(strings.TrimSuffix(strings.TrimSpace(domain), "."))
	ascii, err := idna.Lookup.ToASCII(domain)
	if err != nil || len(ascii) > 253 || !strings.Contains(ascii, ".") || common.Validate.Var(ascii, "hostname_rfc1123") != nil {
		return ""
	}
	return ascii
}

func NormalizeRegistrationBlock(kind, value string) (string, error) {
	switch kind {
	case "fingerprint":
		if len(value) != 64 {
			return "", common.NewMessage("Invalid parameters")
		}
		decoded, err := hex.DecodeString(value)
		if err == nil && len(value) == 64 && len(decoded) == 32 {
			return strings.ToLower(value), nil
		}
	case "ip_prefix":
		prefix, err := netip.ParsePrefix(strings.TrimSpace(value))
		if err == nil && !prefix.Addr().Is4In6() {
			return prefix.Masked().String(), nil
		}
	case "email_domain":
		if domain := NormalizeRegistrationDomain(value); domain != "" {
			return domain, nil
		}
	}
	return "", common.NewMessage("Invalid parameters")
}

func IsRegistrationBlocked(event RegistrationAbuseEvent) (bool, error) {
	var blocks []RegistrationAbuseBlock
	if err := DB.Where("state = ? AND ((kind = ? AND value = ?) OR (kind = ? AND value = ?) OR kind = ?)", "blocked", "fingerprint", event.Fingerprint, "email_domain", event.EmailDomain, "ip_prefix").Find(&blocks).Error; err != nil {
		return false, err
	}
	addr, _ := netip.ParseAddr(event.IP)
	for _, block := range blocks {
		if block.Kind != "ip_prefix" {
			return true, nil
		}
		prefix, err := netip.ParsePrefix(block.Value)
		if err == nil && addr.IsValid() && prefix.Contains(addr.Unmap()) {
			return true, nil
		}
	}
	return false, nil
}

// RecordRegistrationCandidate keeps repeated hits reviewable without automatically
// blocking a shared network. An existing explicit block is never downgraded.
func RecordRegistrationCandidate(event RegistrationAbuseEvent, threshold int) error {
	var hits int64
	if err := DB.Model(&RegistrationAbuseEvent{}).Where("reason = ? AND created_at >= ? AND (ip_prefix = ? OR (fingerprint <> '' AND fingerprint = ?))", "honeypot", common.GetTimestamp()-86400, event.IPPrefix, event.Fingerprint).Count(&hits).Error; err != nil {
		return err
	}
	if hits < int64(threshold) {
		return nil
	}
	for _, item := range []struct{ kind, value string }{{"fingerprint", event.Fingerprint}, {"ip_prefix", event.IPPrefix}} {
		if item.value == "" {
			continue
		}
		row := RegistrationAbuseBlock{Kind: item.kind, Value: item.value, State: "candidate", Hits: int(hits)}
		if err := DB.Clauses(clause.OnConflict{Columns: []clause.Column{{Name: "kind"}, {Name: "value"}}, DoUpdates: clause.Assignments(map[string]any{"hits": hits, "updated_at": common.GetTimestamp()})}).Create(&row).Error; err != nil {
			return err
		}
	}
	return nil
}

type RegistrationRiskSignals struct {
	SubnetRegistrations    int64
	MailboxRegistrations   int64
	FingerprintUser        *User
	VerificationSentAt     int64
	VerificationIneligible bool
}

func GetRegistrationRiskSignals(event RegistrationAbuseEvent, now int64) (RegistrationRiskSignals, error) {
	var signals RegistrationRiskSignals
	if err := DB.Model(&RegistrationAbuseEvent{}).Where("action IN ? AND outcome = ? AND ip_prefix = ? AND created_at >= ?", []string{"register", "oauth_register"}, "registered", event.IPPrefix, now-3600).Count(&signals.SubnetRegistrations).Error; err != nil {
		return signals, err
	}
	if event.EmailHash != "" {
		if err := DB.Model(&User{}).Unscoped().Where("registration_email_hash = ?", event.EmailHash).Count(&signals.MailboxRegistrations).Error; err != nil {
			return signals, err
		}
		var sent RegistrationAbuseEvent
		err := DB.Select("created_at", "reason").Where("action = ? AND outcome = ? AND email_hash = ? AND created_at >= ?", "verification", "sent", event.EmailHash, now-int64(common.VerificationValidMinutes)*60).Order("id desc").First(&sent).Error
		if err != nil && !errors.Is(err, gorm.ErrRecordNotFound) {
			return signals, err
		}
		signals.VerificationSentAt = sent.CreatedAt
		signals.VerificationIneligible = sent.Reason == "custom_rule_deny"
	}
	if event.Fingerprint != "" {
		var user User
		err := DB.Unscoped().Select("id", "registration_ip", "registration_ua", "device_fingerprint").Where("device_fingerprint = ?", event.Fingerprint).Order("id desc").First(&user).Error
		if err != nil && !errors.Is(err, gorm.ErrRecordNotFound) {
			return signals, err
		}
		if err == nil {
			signals.FingerprintUser = &user
		}
	}
	return signals, nil
}

func ListInviteRewards(filter RegistrationAbuseFilter, page *common.PageInfo) ([]InviteReward, int64, error) {
	query := DB.Model(&InviteReward{})
	if filter.InviterID > 0 {
		query = query.Where("inviter_id = ?", filter.InviterID)
	}
	if filter.Status != "" {
		query = query.Where("status = ?", filter.Status)
	}
	if filter.Fingerprint != "" {
		query = query.Where("fingerprint = ?", filter.Fingerprint)
	}
	if filter.IPPrefix != "" {
		query = query.Where("ip_prefix = ?", filter.IPPrefix)
	}
	var count int64
	if err := query.Count(&count).Error; err != nil {
		return nil, 0, err
	}
	var rows []InviteReward
	err := query.Order("id desc").Limit(min(page.GetPageSize(), 100)).Offset(page.GetStartIdx()).Find(&rows).Error
	return rows, count, err
}

func ListRegistrationAbuseEvents(filter RegistrationAbuseFilter, page *common.PageInfo) ([]RegistrationAbuseEvent, int64, error) {
	query := DB.Model(&RegistrationAbuseEvent{})
	if filter.InviterID > 0 {
		query = query.Where("inviter_id = ?", filter.InviterID)
	}
	if filter.Status != "" {
		query = query.Where("outcome = ?", filter.Status)
	}
	if filter.Fingerprint != "" {
		query = query.Where("fingerprint = ?", filter.Fingerprint)
	}
	if filter.IPPrefix != "" {
		query = query.Where("ip_prefix = ?", filter.IPPrefix)
	}
	if filter.Action != "" {
		query = query.Where("action = ?", filter.Action)
	}
	var count int64
	if err := query.Count(&count).Error; err != nil {
		return nil, 0, err
	}
	var rows []RegistrationAbuseEvent
	err := query.Order("id desc").Limit(min(page.GetPageSize(), 100)).Offset(page.GetStartIdx()).Find(&rows).Error
	return rows, count, err
}

// BanInviteRewardUsers only accepts explicitly selected invitees. It cannot ban
// an administrator/root account or silently act on everyone matching a filter.
func BanInviteRewardUsers(ids []int) error {
	if len(ids) == 0 || len(ids) > 100 {
		return common.NewMessage("Invalid parameters")
	}
	slices.Sort(ids)
	ids = slices.Compact(ids)
	var users []User
	if err := DB.Transaction(func(tx *gorm.DB) error {
		var rewards []InviteReward
		if err := tx.Where("id IN ?", ids).Find(&rewards).Error; err != nil {
			return err
		}
		if len(rewards) != len(ids) {
			return common.NewMessage("Invalid parameters")
		}
		userIDs := make([]int, 0, len(rewards))
		for _, reward := range rewards {
			userIDs = append(userIDs, reward.InviteeID)
		}
		slices.Sort(userIDs)
		userIDs = slices.Compact(userIDs)
		if err := lockForUpdate(tx).Where("id IN ?", userIDs).Order("id").Find(&users).Error; err != nil {
			return err
		}
		if len(users) != len(userIDs) {
			return common.NewMessage("Invalid parameters")
		}
		for _, user := range users {
			if user.Role >= common.RoleAdminUser {
				return common.NewMessage("No permission to access users of same or higher level")
			}
		}
		for _, user := range users {
			if _, err := IncrementUserAuthVersionWithTx(tx, user.Id); err != nil {
				return err
			}
			if err := tx.Model(&User{}).Where("id = ?", user.Id).Updates(map[string]any{"status": common.UserStatusDisabled, "invite_eligibility": RegistrationIneligible}).Error; err != nil {
				return err
			}
		}
		return nil
	}); err != nil {
		return err
	}
	for _, user := range users {
		if err := PublishUserAuthCache(user.Id); err != nil {
			return err
		}
		if _, err := RevokeAllUserSessions(user.Id, "registration_abuse"); err != nil {
			return err
		}
	}
	// Reuse the idempotent financial state transition after the ban commits.
	for _, id := range ids {
		if err := RevokeInviteReward(id, "fraud"); err != nil {
			return err
		}
	}
	return nil
}

func CleanupRegistrationAbuseEvents(ctx context.Context, before int64) error {
	for {
		var ids []int
		if err := DB.WithContext(ctx).Model(&RegistrationAbuseEvent{}).Where("created_at < ?", before).Order("id").Limit(500).Pluck("id", &ids).Error; err != nil {
			return err
		}
		if len(ids) == 0 {
			return nil
		}
		if err := DB.WithContext(ctx).Where("id IN ?", ids).Delete(&RegistrationAbuseEvent{}).Error; err != nil {
			return err
		}
	}
}
