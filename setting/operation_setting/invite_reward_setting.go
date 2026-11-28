package operation_setting

import (
	"strconv"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/config"
)

// InviteRewardSetting applies only to invitations recorded after this feature is deployed.
type InviteRewardSetting struct {
	Enabled             bool   `json:"enabled"`
	MinimumTopUpQuota   int    `json:"minimum_top_up_quota"`
	HoldDays            int    `json:"hold_days"`
	DailyLimit          int    `json:"daily_limit"`
	LifetimeQuotaLimit  int    `json:"lifetime_quota_limit"`
	CheckSelfInvite     bool   `json:"check_self_invite"`
	RiskThreshold       int    `json:"risk_threshold"`
	FreezeDebtThreshold int    `json:"freeze_debt_threshold"`
	PublicEmailDomains  string `json:"public_email_domains"`
}

var inviteRewardSetting = InviteRewardSetting{
	Enabled:            true,
	MinimumTopUpQuota:  5000000,
	HoldDays:           7,
	DailyLimit:         10,
	LifetimeQuotaLimit: 0,
	CheckSelfInvite:    true,
	RiskThreshold:      2,
	PublicEmailDomains: "gmail.com,googlemail.com,outlook.com,hotmail.com,live.com,yahoo.com,icloud.com,qq.com,163.com,126.com,proton.me,protonmail.com",
}

func init() { config.GlobalConfig.Register("invite_reward_setting", &inviteRewardSetting) }

func GetInviteRewardSetting() *InviteRewardSetting { return &inviteRewardSetting }

func ValidateInviteRewardOption(key, value string) error {
	field, ok := strings.CutPrefix(key, "invite_reward_setting.")
	if key == "QuotaForInviter" || key == "QuotaForInvitee" {
		field, ok = "reward_quota", true
	}
	if !ok {
		return nil
	}
	switch field {
	case "enabled", "check_self_invite":
		if value == "true" || value == "false" {
			return nil
		}
	case "minimum_top_up_quota", "hold_days", "daily_limit", "lifetime_quota_limit", "risk_threshold", "freeze_debt_threshold", "reward_quota":
		n, err := strconv.ParseInt(value, 10, 64)
		limit := int64(common.MaxWalletQuota)
		if field == "hold_days" {
			limit = 3650
		}
		if field == "daily_limit" {
			limit = 1000000
		}
		if field == "risk_threshold" {
			limit = 100
		}
		if err == nil && n >= 0 && n <= limit && (field != "risk_threshold" || n > 0) {
			return nil
		}
	case "public_email_domains":
		if len(value) <= 8192 {
			return nil
		}
	}
	return common.NewMessage("Invalid parameters")
}
