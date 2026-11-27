package service

import "github.com/QuantumNous/new-api/model"

// RegistrationRuleFacts is the single field registry adapter. Only these facts
// reach custom rules; cookies, passwords, codes and arbitrary headers never do.
func RegistrationRuleFacts(event model.RegistrationAbuseEvent, honeypot string, signals model.RegistrationRiskSignals, score int, now int64) map[string]any {
	facts := map[string]any{
		"ip": event.IP, "ip_prefix": event.IPPrefix, "user_agent": event.UserAgent,
		"email_domain": event.EmailDomain, "fingerprint": event.Fingerprint,
		"fingerprint_present": event.Fingerprint != "",
		"builtin_score":       float64(score),
	}
	if event.Fingerprint != "" {
		facts["device_seen"] = signals.FingerprintUser != nil
	}
	if event.EmailHash != "" {
		facts["mailbox_registered"] = signals.MailboxRegistrations > 0
	}
	if event.IPPrefix != "" {
		facts["subnet_registrations_1h"] = float64(signals.SubnetRegistrations)
	}
	if event.Action != "oauth_register" {
		facts["honeypot_filled"] = honeypot != ""
	}
	if signals.VerificationSentAt > 0 {
		facts["verification_age_seconds"] = float64(max(0, now-signals.VerificationSentAt))
	}
	return facts
}
