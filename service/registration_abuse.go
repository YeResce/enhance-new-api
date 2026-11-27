package service

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/relaykit/dto"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/QuantumNous/new-api/setting/registrationrule"
)

type RegistrationDecision struct {
	Score              int
	Ineligible         bool
	RequireTurnstile   bool
	Reject             bool
	Reason             string
	CustomRules        *registrationrule.Result
	CustomRuleRevision string
}

// EvaluateRegistrationRisk applies the same server-observed signals to form and
// OAuth creation. OAuth has no honeypot and is never challenged during callback.
func EvaluateRegistrationRisk(event model.RegistrationAbuseEvent, honeypot string, oauth bool) (RegistrationDecision, error) {
	cfg := operation_setting.GetRegistrationAbuseSetting()
	decision := RegistrationDecision{}
	if !cfg.Enabled {
		return decision, nil
	}
	if cfg.BlacklistEnabled {
		blocked, err := model.IsRegistrationBlocked(event)
		if err != nil {
			return decision, err
		}
		if blocked {
			decision.Reject, decision.Reason = true, "blacklist"
			return decision, nil
		}
	}
	disposable := false
	for domain := range strings.SplitSeq(cfg.DisposableDomains, ",") {
		blockedDomain := model.NormalizeRegistrationDomain(domain)
		if blockedDomain != "" && (event.EmailDomain == blockedDomain || strings.HasSuffix(event.EmailDomain, "."+blockedDomain)) {
			disposable = true
			break
		}
	}
	if disposable && cfg.DisposableEmailEnabled {
		decision.Reject, decision.Reason = true, "disposable_email"
		return decision, nil
	}
	if !oauth && cfg.HoneypotEnabled && honeypot != "" {
		decision.Score, decision.Reason = 10, "honeypot"
		if cfg.HoneypotMode == "reject" {
			decision.Reject = true
			return decision, nil
		}
		decision.Ineligible = true
	}
	rules := model.CurrentCustomRules()
	if rules.LoadError != nil {
		return decision, rules.LoadError
	}
	customEnabled := rules.Compiled.Policy.Enabled
	if !cfg.RiskEnabled && !customEnabled {
		return decision, nil
	}
	now := common.GetTimestamp()
	signals, err := model.GetRegistrationRiskSignals(event, now)
	if err != nil {
		return decision, err
	}
	if signals.VerificationIneligible {
		decision.Ineligible = true
	}
	if cfg.RiskEnabled {
		if disposable {
			decision.Score += 3
		}
		if !oauth && event.Fingerprint == "" {
			decision.Score += 6
		}
		if signals.FingerprintUser != nil {
			decision.Score += 3
			previous := model.NewRegistrationAbuseEvent("", signals.FingerprintUser.RegistrationIP, signals.FingerprintUser.RegistrationUA, "", event.Fingerprint)
			if previous.IPPrefix != event.IPPrefix || previous.UserAgent != event.UserAgent {
				decision.Score += 3
			}
		}
		if signals.SubnetRegistrations >= int64(cfg.SubnetRiskCount) {
			decision.Score += 3
		}
		if cfg.NormalizeEmailAliases && signals.MailboxRegistrations > 0 {
			decision.Score += 6
		}
		ua := strings.ToLower(event.UserAgent)
		if ua == "" || strings.Contains(ua, "curl/") || strings.Contains(ua, "python") || strings.Contains(ua, "headless") || strings.Contains(ua, "wget") {
			decision.Score += 3
		}
		if !oauth && event.Action == "register" && signals.VerificationSentAt > 0 && now-signals.VerificationSentAt < int64(cfg.MinimumVerificationSeconds) {
			decision.Score += 3
		}
	}
	if customEnabled {
		facts := RegistrationRuleFacts(event, honeypot, signals, decision.Score, now)
		result := rules.Compiled.Evaluate(event.Action, facts)
		decision.CustomRules = &result
		decision.CustomRuleRevision = rules.Revision
		if result.Mode == "enforce" {
			decision.Reject = decision.Reject || result.Reject
			decision.RequireTurnstile = decision.RequireTurnstile || result.Challenge
			decision.Ineligible = decision.Ineligible || result.DenyInvitation
			decision.Score = min(100, decision.Score+result.AddedScore)
			// A built-in reason such as "honeypot" stays: candidate tracking and
			// abuse alerts read it, and custom rules never weaken built-in
			// protection. Custom hits stay visible through their own audit rows.
			if decision.Reason == "" {
				switch {
				case result.DenyInvitation && event.Action == "verification":
					decision.Reason = "custom_rule_deny"
				case result.Reject || result.Challenge || result.DenyInvitation || result.AddedScore > 0:
					decision.Reason = "custom_rule"
				}
			}
		}
	}
	if decision.Score >= max(cfg.HighThreshold, cfg.MediumThreshold) {
		decision.Ineligible = true
	}
	if decision.Score >= cfg.MediumThreshold && !decision.Ineligible && !oauth {
		decision.RequireTurnstile = true
	}
	if decision.Reason == "" && decision.Score > 0 {
		decision.Reason = "risk_signals"
	}
	return decision, nil
}

// VerifyRegistrationTurnstile fails closed and validates host binding using
// Cloudflare's server response. HTTP response bodies and tokens are never logged.
func VerifyRegistrationTurnstile(ctx context.Context, token, ip, host string) error {
	if token == "" || len(token) > 2048 || common.TurnstileSiteKey == "" || common.TurnstileSecretKey == "" {
		return fmt.Errorf("turnstile unavailable")
	}
	body := url.Values{"secret": {common.TurnstileSecretKey}, "response": {token}, "remoteip": {ip}}
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, "https://challenges.cloudflare.com/turnstile/v0/siteverify", strings.NewReader(body.Encode()))
	if err != nil {
		return err
	}
	request.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	response, err := (&http.Client{Timeout: 10 * time.Second}).Do(request)
	if err != nil {
		return fmt.Errorf("turnstile transport failed")
	}
	defer response.Body.Close()
	var result struct {
		Success  bool   `json:"success"`
		Hostname string `json:"hostname"`
	}
	if response.StatusCode != http.StatusOK || common.DecodeJson(io.LimitReader(response.Body, 8192), &result) != nil || !result.Success {
		return fmt.Errorf("turnstile verification failed")
	}
	// Host is the incoming browser-facing origin; use URL parsing for IPv6/ports.
	origin, err := url.Parse("https://" + host)
	if err != nil || result.Hostname == "" || !strings.EqualFold(result.Hostname, origin.Hostname()) {
		return fmt.Errorf("turnstile hostname mismatch")
	}
	return nil
}

// ProcessRegistrationAbuseAlerts runs under the existing cluster task lease.
// Only root recipients are selected; enabling this uses their configured channel.
func ProcessRegistrationAbuseAlerts(ctx context.Context) error {
	cfg := operation_setting.GetRegistrationAbuseSetting()
	if !cfg.Enabled || !cfg.AlertEnabled {
		return nil
	}
	now := common.GetTimestamp()
	var last model.RegistrationAbuseEvent
	if err := model.DB.WithContext(ctx).Where("action = ?", "abuse_alert").Order("id desc").Limit(1).Find(&last).Error; err != nil {
		return err
	}
	window := int64(cfg.AlertWindowMinutes) * 60
	if last.CreatedAt > now-window {
		return nil
	}
	var rows []model.RegistrationAbuseEvent
	if err := model.DB.WithContext(ctx).Where("created_at >= ? AND action IN ?", now-window, []string{"register", "oauth_register", "verification"}).Order("id desc").Limit(10000).Find(&rows).Error; err != nil {
		return err
	}
	counts := map[string]int{}
	for _, row := range rows {
		if row.Outcome == "registered" {
			counts["registrations"]++
			if row.InviterID > 0 {
				counts[fmt.Sprintf("inviter:%d", row.InviterID)]++
			}
		}
		if row.IPPrefix != "" {
			counts["subnet:"+row.IPPrefix]++
		}
		if row.Reason == "honeypot" {
			counts["honeypot"]++
		}
	}
	triggered := false
	for _, count := range counts {
		if count >= cfg.AlertThreshold {
			triggered = true
			break
		}
	}
	if !triggered {
		return nil
	}
	if err := model.DB.WithContext(ctx).Create(&model.RegistrationAbuseEvent{Action: "abuse_alert", Outcome: "sent", Reason: "threshold", CreatedAt: now}).Error; err != nil {
		return err
	}
	notifyAdmins("registration_abuse", func(role int, _ dto.UserSetting) bool { return role == common.RoleRootUser }, func(lang string) (string, string) {
		return i18n.Translate(lang, i18n.MsgRegistrationAbuseSubject), i18n.Translate(lang, i18n.MsgRegistrationAbuseContent)
	})
	return nil
}
