package operation_setting

import (
	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/config"
	"strconv"
	"strings"
)

// RegistrationAbuseSetting controls registration eligibility, never authentication assurance.
type RegistrationAbuseSetting struct {
	Enabled                    bool   `json:"enabled"`
	RateLimitEnabled           bool   `json:"rate_limit_enabled"`
	IPHourly                   int    `json:"ip_hourly"`
	IPDaily                    int    `json:"ip_daily"`
	SubnetHourly               int    `json:"subnet_hourly"`
	DeviceDaily                int    `json:"device_daily"`
	DomainHourly               int    `json:"domain_hourly"`
	HoneypotEnabled            bool   `json:"honeypot_enabled"`
	HoneypotMode               string `json:"honeypot_mode"`
	DisposableEmailEnabled     bool   `json:"disposable_email_enabled"`
	DisposableDomains          string `json:"disposable_domains"`
	NormalizeEmailAliases      bool   `json:"normalize_email_aliases"`
	RiskEnabled                bool   `json:"risk_enabled"`
	MediumThreshold            int    `json:"medium_threshold"`
	HighThreshold              int    `json:"high_threshold"`
	MinimumVerificationSeconds int    `json:"minimum_verification_seconds"`
	SubnetRiskCount            int    `json:"subnet_risk_count"`
	BlacklistEnabled           bool   `json:"blacklist_enabled"`
	CandidateHits              int    `json:"candidate_hits"`
	AlertEnabled               bool   `json:"alert_enabled"`
	AlertThreshold             int    `json:"alert_threshold"`
	AlertWindowMinutes         int    `json:"alert_window_minutes"`
	RetentionDays              int    `json:"retention_days"`
}

var registrationAbuseSetting = RegistrationAbuseSetting{
	Enabled: true, RateLimitEnabled: true, IPHourly: 20, IPDaily: 50, SubnetHourly: 100, DeviceDaily: 3, DomainHourly: 200,
	HoneypotEnabled: true, HoneypotMode: "reject", DisposableEmailEnabled: true,
	DisposableDomains:     "mailinator.com,guerrillamail.com,guerrillamail.net,guerrillamail.org,sharklasers.com,grr.la,10minutemail.com,10minutemail.net,temp-mail.org,tempmail.com,throwawaymail.com,yopmail.com,maildrop.cc,dispostable.com,getnada.com",
	NormalizeEmailAliases: true, RiskEnabled: true, MediumThreshold: 3, HighThreshold: 6, MinimumVerificationSeconds: 5, SubnetRiskCount: 5,
	BlacklistEnabled: true, CandidateHits: 3, AlertThreshold: 20, AlertWindowMinutes: 10, RetentionDays: 30,
}

func init()                                                  { config.GlobalConfig.Register("registration_abuse_setting", &registrationAbuseSetting) }
func GetRegistrationAbuseSetting() *RegistrationAbuseSetting { return &registrationAbuseSetting }

func ValidateRegistrationAbuseOption(key, value string) error {
	field, ok := strings.CutPrefix(key, "registration_abuse_setting.")
	if !ok {
		return nil
	}
	switch field {
	case "enabled", "rate_limit_enabled", "honeypot_enabled", "disposable_email_enabled", "normalize_email_aliases", "risk_enabled", "blacklist_enabled", "alert_enabled":
		if value == "true" || value == "false" {
			return nil
		}
	case "honeypot_mode":
		if value == "reject" || value == "score" {
			return nil
		}
	case "disposable_domains":
		if len(value) <= 32768 {
			return nil
		}
	case "ip_hourly", "ip_daily", "subnet_hourly", "device_daily", "domain_hourly", "medium_threshold", "high_threshold", "minimum_verification_seconds", "subnet_risk_count", "candidate_hits", "alert_threshold", "alert_window_minutes", "retention_days":
		n, err := strconv.Atoi(value)
		minimum, maximum := 1, 1000000
		if field == "minimum_verification_seconds" {
			minimum, maximum = 0, 600
		}
		if field == "medium_threshold" || field == "high_threshold" {
			maximum = 100
		}
		if field == "alert_window_minutes" {
			maximum = 1440
		}
		if field == "retention_days" {
			maximum = 3650
		}
		if err == nil && n >= minimum && n <= maximum {
			return nil
		}
	}
	return common.NewMessage("Invalid parameters")
}
