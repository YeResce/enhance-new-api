package controller

import (
	"crypto/sha256"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/QuantumNous/new-api/setting/registrationrule"
	"github.com/gin-gonic/gin"
	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/driver/mysql"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
)

func customRulesFixture(t *testing.T) {
	t.Helper()
	setupRegistrationAbuseTest(t)
	require.NoError(t, model.DB.AutoMigrate(&model.Option{}, &model.SystemTask{}))
	previous := model.CurrentCustomRules().Document
	t.Cleanup(func() {
		row := model.Option{}
		err := model.DB.Where(&model.Option{Key: registrationrule.OptionKey}).First(&row).Error
		raw := row.Value
		if err == gorm.ErrRecordNotFound {
			raw = `{"policy":` + registrationrule.DefaultPolicy + `,"layout":{}}`
		} else {
			require.NoError(t, err)
		}
		revision := fmt.Sprintf("%x", sha256.Sum256([]byte(raw)))
		_, err = model.SaveCustomRules(previous, revision)
		require.NoError(t, err)
	})
}

func ruleDocument(t *testing.T, mode, action string) model.CustomRuleDocument {
	t.Helper()
	score := ""
	if action == "score" {
		score = `,"score":3`
	}
	raw := fmt.Sprintf(`{"policy":{"version":1,"enabled":true,"mode":%q,"rules":[{"id":"test-rule","name":"Test rule","enabled":true,"scope":"register","when":{"kind":"compare","field":"email_domain","op":"eq","value":"example.com"},"actions":[{"kind":%q%s}]}]},"layout":{}}`, mode, action, score)
	state, err := model.ParseCustomRuleDocument(raw)
	require.NoError(t, err)
	return state.Document
}

func TestCustomRuleValidationAndMissingData(t *testing.T) {
	document := ruleDocument(t, "enforce", "reject")
	raw, err := common.Marshal(document.Policy)
	require.NoError(t, err)
	policy, err := registrationrule.Compile(string(raw))
	require.NoError(t, err)
	assert.True(t, policy.Evaluate("register", map[string]any{"email_domain": "example.com"}).Reject)
	assert.False(t, policy.Evaluate("verification", map[string]any{"email_domain": "example.com"}).Reject)
	for _, change := range []struct{ name, old, new string }{
		{"unknown field", `"email_domain"`, `"password"`}, {"unknown action", `"reject"`, `"allow"`},
		{"wrong type", `"value":"example.com"`, `"value":true`},
		{"unknown member", `"enabled":true`, `"enabled":true,"script":"run()"`},
		{"unknown version", `"version":1`, `"version":99`},
		{"invalid regex", `"op":"eq","value":"example.com"`, `"op":"regex","value":"["`},
		{"oauth challenge", `"scope":"register"`, `"scope":"oauth_register"`},
	} {
		t.Run(change.name, func(t *testing.T) {
			source := string(raw)
			if change.name == "oauth challenge" {
				source = strings.Replace(source, `"reject"`, `"challenge"`, 1)
			}
			_, err := registrationrule.Compile(strings.Replace(source, change.old, change.new, 1))
			require.Error(t, err)
		})
	}
	document.Policy.Rules[0].When = registrationrule.Condition{Kind: "not", Children: []registrationrule.Condition{{Kind: "compare", Field: "verification_age_seconds", Op: "lt", Value: common.RawMessage(`5`)}}}
	raw, err = common.Marshal(document.Policy)
	require.NoError(t, err)
	policy, err = registrationrule.Compile(string(raw))
	require.NoError(t, err)
	result := policy.Evaluate("register", map[string]any{})
	assert.False(t, result.Reject)
	assert.False(t, result.Rules[0].Condition.Available, "NOT must not turn missing data into a match")
	assert.True(t, policy.Evaluate("register", map[string]any{"verification_age_seconds": float64(10)}).Reject)
	document.Policy.Rules[0].When = registrationrule.Condition{Kind: "not", Children: []registrationrule.Condition{{Kind: "compare", Field: "device_seen", Op: "eq", Value: common.RawMessage(`true`)}}}
	raw, err = common.Marshal(document.Policy)
	require.NoError(t, err)
	policy, err = registrationrule.Compile(string(raw))
	require.NoError(t, err)
	facts := service.RegistrationRuleFacts(model.RegistrationAbuseEvent{Action: "register"}, "", model.RegistrationRiskSignals{}, 0, common.GetTimestamp())
	assert.False(t, policy.Evaluate("register", facts).Reject, "absence of fingerprint data must remain unknown under NOT")
}

func TestCustomRuleObservationAndActionComposition(t *testing.T) {
	for _, tc := range []struct {
		mode, action                  string
		reject, challenge, ineligible bool
		score                         int
	}{
		{"monitor", "reject", false, false, false, 0}, {"enforce", "reject", true, false, false, 0},
		{"enforce", "challenge", false, true, false, 0}, {"enforce", "deny_invitation", false, false, true, 0},
		{"enforce", "score", false, true, false, 3},
	} {
		t.Run(tc.mode+tc.action, func(t *testing.T) {
			customRulesFixture(t)
			document := ruleDocument(t, tc.mode, tc.action)
			_, err := model.SaveCustomRules(document, model.CurrentCustomRules().Revision)
			require.NoError(t, err)
			event := model.NewRegistrationAbuseEvent("register", "192.0.2.4", "Mozilla/5.0", "guest@example.com", strings.Repeat("a", 64))
			decision, err := service.EvaluateRegistrationRisk(event, "", false)
			require.NoError(t, err)
			assert.Equal(t, tc.reject, decision.Reject)
			assert.Equal(t, tc.challenge, decision.RequireTurnstile)
			assert.Equal(t, tc.ineligible, decision.Ineligible)
			assert.Equal(t, tc.score, decision.Score)
			require.NotNil(t, decision.CustomRules)
			assert.True(t, decision.CustomRules.Rules[0].Matched)
		})
	}
}

func TestCustomRuleGatePreviewAndPermissions(t *testing.T) {
	customRulesFixture(t)
	document := ruleDocument(t, "enforce", "reject")
	_, err := model.SaveCustomRules(document, model.CurrentCustomRules().Revision)
	require.NoError(t, err)
	event := model.NewRegistrationAbuseEvent("register", "192.0.2.4", "Mozilla/5.0", "guest@example.com", strings.Repeat("a", 64))
	response := httptest.NewRecorder()
	ctx, _ := gin.CreateTestContext(response)
	ctx.Request = httptest.NewRequest(http.MethodPost, "https://example.com/api/user/register", nil)
	decision, allowed := checkRegistrationAbuse(ctx, &event, "", false)
	assert.False(t, allowed)
	assert.Contains(t, response.Body.String(), registrationFailure)
	assert.NotContains(t, response.Body.String(), "test-rule")
	// The request ends here, which is when its audit is stored.
	recordRegistrationAbuseEvent(&event, decision)
	var count int64
	require.NoError(t, model.DB.Model(&model.RegistrationAbuseEvent{}).Where("action = ?", "custom_rule").Count(&count).Error)
	assert.EqualValues(t, 1, count)
	var stored int64
	require.NoError(t, model.DB.Model(&model.RegistrationAbuseEvent{}).Count(&stored).Error)
	before := model.CurrentCustomRules().Revision
	payload, err := common.Marshal(map[string]any{"document": document, "scope": "register", "facts": map[string]any{"email_domain": "example.com"}})
	require.NoError(t, err)
	for _, role := range []int{common.RoleCommonUser, common.RoleAdminUser, common.RoleRootUser} {
		response = httptest.NewRecorder()
		ctx, _ = gin.CreateTestContext(response)
		ctx.Set("role", role)
		ctx.Request = httptest.NewRequest(http.MethodPost, "/api/option/custom_rules/preview", strings.NewReader(string(payload)))
		PreviewCustomRules(ctx)
		var output struct {
			Success bool                    `json:"success"`
			Data    registrationrule.Result `json:"data"`
		}
		require.NoError(t, common.Unmarshal(response.Body.Bytes(), &output))
		assert.Equal(t, role == common.RoleRootUser, output.Success)
		if output.Success {
			assert.True(t, output.Data.Reject)
		}
	}
	assert.Equal(t, before, model.CurrentCustomRules().Revision)
	var after int64
	require.NoError(t, model.DB.Model(&model.RegistrationAbuseEvent{}).Count(&after).Error)
	assert.Equal(t, stored, after, "preview must not add registration audit events")
	assert.Error(t, model.UpdateOption(registrationrule.OptionKey, `{}`), "general option API must not bypass rule validation and revision checks")
	response = httptest.NewRecorder()
	ctx, _ = gin.CreateTestContext(response)
	GetOptions(ctx)
	var options struct {
		Data []model.Option `json:"data"`
	}
	require.NoError(t, common.Unmarshal(response.Body.Bytes(), &options))
	for _, option := range options.Data {
		assert.NotEqual(t, registrationrule.OptionKey, option.Key, "the general options endpoint must not expose session-only rules")
	}
}

func TestCustomRuleEnforceKeepsBuiltinHoneypotReason(t *testing.T) {
	for _, action := range []string{"score", "challenge", "deny_invitation"} {
		t.Run(action, func(t *testing.T) {
			customRulesFixture(t)
			cfg := operation_setting.GetRegistrationAbuseSetting()
			// Any mode other than "reject" keeps the request going after the honeypot.
			cfg.HoneypotMode, cfg.CandidateHits = "flag", 1
			_, err := model.SaveCustomRules(ruleDocument(t, "enforce", action), model.CurrentCustomRules().Revision)
			require.NoError(t, err)
			event := model.NewRegistrationAbuseEvent("register", "192.0.2.4", "Mozilla/5.0", "guest@example.com", strings.Repeat("a", 64))
			response := httptest.NewRecorder()
			ctx, _ := gin.CreateTestContext(response)
			ctx.Request = httptest.NewRequest(http.MethodPost, "https://example.com/api/user/register", nil)
			decision, _ := checkRegistrationAbuse(ctx, &event, "filled", false)
			assert.Equal(t, "honeypot", event.Reason, "a custom hit must not hide the built-in honeypot reason")
			assert.True(t, decision.Ineligible)
			require.NotNil(t, decision.CustomRules)
			assert.True(t, decision.CustomRules.Rules[0].Matched, "the custom action still applies")
			if event.Outcome == "" {
				event.Outcome = "registered"
			}
			recordRegistrationAbuseEvent(&event, decision)
			var candidates int64
			require.NoError(t, model.DB.Model(&model.RegistrationAbuseBlock{}).Where("state = ?", "candidate").Count(&candidates).Error)
			assert.EqualValues(t, 2, candidates, "the fingerprint and subnet candidates are still recorded")
			var hits int64
			require.NoError(t, model.DB.Model(&model.RegistrationAbuseEvent{}).Where("action = ?", "custom_rule").Count(&hits).Error)
			assert.EqualValues(t, 1, hits, "the custom hit stays visible in the audit")
		})
	}
}

func TestCustomRuleAuditRowsKeepTheRequestLinkage(t *testing.T) {
	customRulesFixture(t)
	document := ruleDocument(t, "enforce", "deny_invitation")
	second := document.Policy.Rules[0]
	second.ID, second.Name = "second-rule", "Second rule"
	document.Policy.Rules = append(document.Policy.Rules, second)
	_, err := model.SaveCustomRules(document, model.CurrentCustomRules().Revision)
	require.NoError(t, err)
	revision := model.CurrentCustomRules().Revision
	event := model.NewRegistrationAbuseEvent("register", "192.0.2.4", "Mozilla/5.0", "guest@example.com", strings.Repeat("a", 64))
	response := httptest.NewRecorder()
	ctx, _ := gin.CreateTestContext(response)
	ctx.Request = httptest.NewRequest(http.MethodPost, "https://example.com/api/user/register", nil)
	decision, allowed := checkRegistrationAbuse(ctx, &event, "", false)
	require.True(t, allowed)
	var early int64
	require.NoError(t, model.DB.Model(&model.RegistrationAbuseEvent{}).Where("action = ?", "custom_rule").Count(&early).Error)
	assert.Zero(t, early, "rule hits are stored with the request they belong to")
	// The inviter and user are only known once the request completes.
	event.InviterID, event.UserID, event.Outcome = 7, 9, "registered"
	recordRegistrationAbuseEvent(&event, decision)
	var rows []model.RegistrationAbuseEvent
	require.NoError(t, model.DB.Where("action = ?", "custom_rule").Order("reason").Find(&rows).Error)
	require.Len(t, rows, 2)
	for i, id := range []string{"second-rule", "test-rule"} {
		assert.Equal(t, id+"@"+revision[:12], rows[i].Reason)
		assert.Equal(t, "enforce", rows[i].Outcome)
		assert.Equal(t, 7, rows[i].InviterID, "rule hits keep the inviter of the request")
		assert.Equal(t, 9, rows[i].UserID)
		assert.Equal(t, event.CreatedAt, rows[i].CreatedAt, "rule hits share the timestamp of the request")
	}
	var main int64
	require.NoError(t, model.DB.Model(&model.RegistrationAbuseEvent{}).Where("action = ? AND outcome = ?", "register", "registered").Count(&main).Error)
	assert.EqualValues(t, 1, main)
}

func TestCustomRuleSyncLeavesUnchangedRulesInPlace(t *testing.T) {
	customRulesFixture(t)
	saved, err := model.SaveCustomRules(ruleDocument(t, "monitor", "reject"), model.CurrentCustomRules().Revision)
	require.NoError(t, err)
	require.NoError(t, model.LoadOptionsFromDatabase())
	active := model.CurrentCustomRules()
	assert.Equal(t, saved.Revision, active.Revision)
	require.NoError(t, model.LoadOptionsFromDatabase())
	assert.Same(t, active, model.CurrentCustomRules(), "unchanged rules are not parsed and compiled again")
}

func TestCustomRuleVerificationEligibilityAndExistingProtection(t *testing.T) {
	customRulesFixture(t)
	document := ruleDocument(t, "enforce", "deny_invitation")
	document.Policy.Rules[0].Scope = "verification"
	_, err := model.SaveCustomRules(document, model.CurrentCustomRules().Revision)
	require.NoError(t, err)
	event := model.NewRegistrationAbuseEvent("verification", "192.0.2.4", "Mozilla/5.0", "guest@example.com", strings.Repeat("a", 64))
	decision, err := service.EvaluateRegistrationRisk(event, "", false)
	require.NoError(t, err)
	assert.Equal(t, "custom_rule_deny", decision.Reason)
	event.Outcome, event.Reason = "sent", decision.Reason
	require.NoError(t, model.DB.Create(&event).Error)
	event.Action = "register"
	decision, err = service.EvaluateRegistrationRisk(event, "", false)
	require.NoError(t, err)
	assert.True(t, decision.Ineligible)
	document = ruleDocument(t, "monitor", "score")
	_, err = model.SaveCustomRules(document, model.CurrentCustomRules().Revision)
	require.NoError(t, err)
	decision, err = service.EvaluateRegistrationRisk(event, "filled", false)
	require.NoError(t, err)
	assert.True(t, decision.Reject, "observation must not bypass the built-in honeypot")
}

func TestCustomRuleCorruptConfigurationFailsClosedAndCanBeRepaired(t *testing.T) {
	customRulesFixture(t)
	document := ruleDocument(t, "monitor", "reject")
	_, err := model.SaveCustomRules(document, model.CurrentCustomRules().Revision)
	require.NoError(t, err)
	require.NoError(t, model.DB.Model(&model.Option{}).Where(&model.Option{Key: registrationrule.OptionKey}).Update("value", `{"broken":true}`).Error)
	require.NoError(t, model.LoadOptionsFromDatabase())
	event := model.NewRegistrationAbuseEvent("register", "192.0.2.4", "Mozilla/5.0", "guest@example.com", strings.Repeat("a", 64))
	_, err = service.EvaluateRegistrationRisk(event, "", false)
	require.Error(t, err)
	repaired, err := model.SaveCustomRules(document, model.CurrentCustomRules().Revision)
	require.NoError(t, err)
	assert.Nil(t, repaired.LoadError)
	_, err = service.EvaluateRegistrationRisk(event, "", false)
	require.NoError(t, err)
}

func TestCustomRuleHTTPValidationRejectsUnknownFieldsAndOversizedBodies(t *testing.T) {
	customRulesFixture(t)
	document := ruleDocument(t, "enforce", "reject")
	raw, err := common.Marshal(map[string]any{"document": document, "revision": model.CurrentCustomRules().Revision})
	require.NoError(t, err)
	for _, body := range []string{strings.Replace(string(raw), `"field":"email_domain"`, `"field":"email_domain","script":"ignored()"`, 1), string(raw) + ` {}`, string(raw) + strings.Repeat(" ", registrationrule.MaxBytes)} {
		response := httptest.NewRecorder()
		ctx, _ := gin.CreateTestContext(response)
		ctx.Set("role", common.RoleRootUser)
		ctx.Request = httptest.NewRequest(http.MethodPut, "/api/option/custom_rules", strings.NewReader(body))
		SaveCustomRules(ctx)
		var output struct {
			Success bool `json:"success"`
		}
		require.NoError(t, common.Unmarshal(response.Body.Bytes(), &output))
		assert.False(t, output.Success, response.Body.String())
	}
	assert.False(t, model.CurrentCustomRules().Document.Policy.Enabled)
}

// compileTestRule compiles a single enabled rule from JSON condition and
// action fragments, so cases can be written as the JSON an administrator sends.
func compileTestRule(t *testing.T, scope, when, actions string) *registrationrule.Compiled {
	t.Helper()
	raw := fmt.Sprintf(`{"version":1,"enabled":true,"mode":"monitor","rules":[{"id":"test-rule","name":"Test rule","enabled":true,"scope":%q,"when":%s,"actions":%s}]}`, scope, when, actions)
	policy, err := registrationrule.Compile(raw)
	require.NoError(t, err)
	return policy
}

func TestCustomRuleCompileNormalizesStructuredValues(t *testing.T) {
	for _, tc := range []struct {
		name, when, stored, facts string
	}{
		{"an unmasked IPv4 subnet", `{"kind":"compare","field":"ip_prefix","op":"eq","value":"192.0.2.9/24"}`, `"192.0.2.0/24"`, `{"ip_prefix":"192.0.2.0/24"}`},
		{"an unmasked IPv6 subnet", `{"kind":"compare","field":"ip_prefix","op":"eq","value":"2001:DB8::1/64"}`, `"2001:db8::/64"`, `{"ip_prefix":"2001:db8::/64"}`},
		{"an uppercase fingerprint", `{"kind":"compare","field":"fingerprint","op":"eq","value":"` + strings.Repeat("A", 64) + `"}`, `"` + strings.Repeat("a", 64) + `"`, `{"fingerprint":"` + strings.Repeat("a", 64) + `"}`},
		{"an IP written in another form", `{"kind":"compare","field":"ip","op":"eq","value":"2001:DB8::1"}`, `"2001:db8::1"`, `{"ip":"2001:db8::1"}`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			policy := compileTestRule(t, "register", tc.when, `[{"kind":"deny_invitation"}]`)
			var facts map[string]any
			require.NoError(t, common.UnmarshalJsonStr(tc.facts, &facts))
			// The stored condition is rewritten, so what is saved is what runs.
			assert.JSONEq(t, tc.stored, string(policy.Policy.Rules[0].When.Value))
			assert.True(t, policy.Evaluate("register", facts).DenyInvitation, "the normalized value matches the canonical runtime value")
		})
	}
	for _, tc := range []struct{ name, when string }{
		{"a subnet without a prefix length", `{"kind":"compare","field":"ip_prefix","op":"eq","value":"10.0.0.1"}`},
		{"an invalid prefix length", `{"kind":"compare","field":"ip_prefix","op":"eq","value":"10.0.0.0/33"}`},
		{"an IPv4-mapped subnet", `{"kind":"compare","field":"ip_prefix","op":"eq","value":"::ffff:10.0.0.0/120"}`},
		{"a fingerprint that is too short", `{"kind":"compare","field":"fingerprint","op":"eq","value":"abc"}`},
		{"a fingerprint outside the hex alphabet", `{"kind":"compare","field":"fingerprint","op":"eq","value":"` + strings.Repeat("g", 64) + `"}`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			raw := fmt.Sprintf(`{"version":1,"enabled":true,"mode":"monitor","rules":[{"id":"test-rule","name":"Test rule","enabled":true,"scope":"register","when":%s,"actions":[{"kind":"deny_invitation"}]}]}`, tc.when)
			_, err := registrationrule.Compile(raw)
			require.Error(t, err, "a value that can never match is rejected instead of saved")
		})
	}
}

func TestCustomRuleConditionSemantics(t *testing.T) {
	const knownUnknown = `{"kind":"all","children":[{"kind":"compare","field":"user_agent","op":"eq","value":"curl"},{"kind":"compare","field":"device_seen","op":"eq","value":true}]}`
	for _, tc := range []struct {
		name               string
		when               string
		facts              map[string]any
		matched, available bool
	}{
		{"contains is case sensitive", `{"kind":"compare","field":"user_agent","op":"contains","value":"python"}`, map[string]any{"user_agent": "Python/3"}, false, true},
		{"contains matches a substring", `{"kind":"compare","field":"user_agent","op":"contains","value":"python"}`, map[string]any{"user_agent": "python-requests/2"}, true, true},
		{"prefix", `{"kind":"compare","field":"user_agent","op":"prefix","value":"curl"}`, map[string]any{"user_agent": "curl/8.5"}, true, true},
		{"suffix", `{"kind":"compare","field":"email_domain","op":"suffix","value":"mail.com"}`, map[string]any{"email_domain": "gmail.com"}, true, true},
		{"a case insensitive expression", `{"kind":"compare","field":"user_agent","op":"regex","value":"(?i)^(curl|wget)"}`, map[string]any{"user_agent": "CURL/8.5"}, true, true},
		{"an IPv4 address inside the subnet", `{"kind":"compare","field":"ip","op":"in_cidr","value":"192.0.2.0/24"}`, map[string]any{"ip": "192.0.2.20"}, true, true},
		{"an IPv4 address outside the subnet", `{"kind":"compare","field":"ip","op":"in_cidr","value":"192.0.2.0/24"}`, map[string]any{"ip": "192.0.3.1"}, false, true},
		{"an IPv6 address inside the subnet", `{"kind":"compare","field":"ip","op":"in_cidr","value":"2001:db8::/64"}`, map[string]any{"ip": "2001:db8::1"}, true, true},
		{"an IPv4-mapped address is checked as IPv4", `{"kind":"compare","field":"ip","op":"in_cidr","value":"192.0.2.0/24"}`, map[string]any{"ip": "::ffff:192.0.2.20"}, true, true},
		{"IP equality ignores letter case", `{"kind":"compare","field":"ip","op":"eq","value":"2001:DB8::1"}`, map[string]any{"ip": "2001:db8::1"}, true, true},
		{"inequality", `{"kind":"compare","field":"email_domain","op":"neq","value":"example.com"}`, map[string]any{"email_domain": "example.org"}, true, true},
		{"greater is false for an equal number", `{"kind":"compare","field":"builtin_score","op":"gt","value":5}`, map[string]any{"builtin_score": float64(5)}, false, true},
		{"greater or equal is true for an equal number", `{"kind":"compare","field":"builtin_score","op":"gte","value":5}`, map[string]any{"builtin_score": float64(5)}, true, true},
		{"less is false for an equal number", `{"kind":"compare","field":"builtin_score","op":"lt","value":5}`, map[string]any{"builtin_score": float64(5)}, false, true},
		{"less or equal is true for an equal number", `{"kind":"compare","field":"builtin_score","op":"lte","value":5}`, map[string]any{"builtin_score": float64(5)}, true, true},
		{"numeric inequality is false for an equal number", `{"kind":"compare","field":"builtin_score","op":"neq","value":5}`, map[string]any{"builtin_score": float64(5)}, false, true},
		{"a boolean false value matches", `{"kind":"compare","field":"device_seen","op":"eq","value":false}`, map[string]any{"device_seen": false}, true, true},
		{"an empty text value is unavailable", `{"kind":"compare","field":"user_agent","op":"neq","value":"x"}`, map[string]any{"user_agent": ""}, false, false},
		{"a missing fact is unavailable", `{"kind":"compare","field":"device_seen","op":"eq","value":true}`, map[string]any{}, false, false},
		{"a fact of another type is unavailable", `{"kind":"compare","field":"device_seen","op":"eq","value":true}`, map[string]any{"device_seen": "yes"}, false, false},
		{"all needs every condition", knownUnknown, map[string]any{"user_agent": "curl"}, false, false},
		{"any passes with a match and an unknown condition", strings.Replace(knownUnknown, `"all"`, `"any"`, 1), map[string]any{"user_agent": "curl"}, true, true},
		{"any stays unavailable without a match and an unknown condition", strings.Replace(knownUnknown, `"all"`, `"any"`, 1), map[string]any{"user_agent": "wget"}, false, false},
		{"not does not turn an unknown condition into a match", `{"kind":"not","children":[{"kind":"compare","field":"device_seen","op":"eq","value":true}]}`, map[string]any{}, false, false},
		{"not inverts a known condition", `{"kind":"not","children":[{"kind":"compare","field":"user_agent","op":"eq","value":"x"}]}`, map[string]any{"user_agent": "curl"}, true, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			condition := compileTestRule(t, "register", tc.when, `[{"kind":"deny_invitation"}]`).Evaluate("register", tc.facts).Rules[0].Condition
			assert.Equal(t, tc.matched, condition.Matched)
			assert.Equal(t, tc.available, condition.Available)
		})
	}
}

func TestCustomRuleScoreActionsStopAtHundred(t *testing.T) {
	const condition = `{"kind":"compare","field":"builtin_score","op":"gte","value":0}`
	policy := compileTestRule(t, "register", condition, `[{"kind":"score","score":60}]`)
	second := compileTestRule(t, "register", condition, `[{"kind":"score","score":60},{"kind":"deny_invitation"}]`)
	first := policy.Policy.Rules[0]
	first.ID, first.Name = "first-rule", "First rule"
	other := second.Policy.Rules[0]
	other.ID, other.Name = "second-rule", "Second rule"
	policy.Policy.Rules = []registrationrule.Rule{first, other}
	raw, err := common.Marshal(policy.Policy)
	require.NoError(t, err)
	merged, err := registrationrule.Compile(string(raw))
	require.NoError(t, err)
	result := merged.Evaluate("register", map[string]any{"builtin_score": float64(1)})
	assert.Equal(t, 100, result.AddedScore, "risk points from several rules never exceed the score ceiling")
	assert.True(t, result.DenyInvitation)
	assert.Len(t, result.Rules, 2)
}

func TestCustomRuleCompileRejectsOutOfLimitValues(t *testing.T) {
	const condition = `{"kind":"compare","field":"user_agent","op":"eq","value":"curl"}`
	const rule = `{"id":"limit-rule","name":"Limit rule","enabled":true,"scope":"register","when":` + condition + `,"actions":[{"kind":"deny_invitation"}]}`
	base := `{"version":1,"enabled":true,"mode":"monitor","rules":[` + rule + `]}`
	for _, tc := range []struct {
		name   string
		mutate func(policy string) string
	}{
		{"a missing property", func(p string) string { return strings.Replace(p, `"enabled":true,"scope"`, `"scope"`, 1) }},
		{"an unknown property", func(p string) string {
			return strings.Replace(p, `"name":"Limit rule"`, `"name":"Limit rule","script":"run()"`, 1)
		}},
		{"a null property", func(p string) string { return strings.Replace(p, `"value":"curl"`, `"value":null`, 1) }},
		{"six nesting levels", func(p string) string {
			nested := condition
			for range 5 {
				nested = `{"kind":"not","children":[` + nested + `]}`
			}
			return strings.Replace(p, condition, nested, 1)
		}},
		{"five actions", func(p string) string {
			return strings.Replace(p, `"actions":[{"kind":"deny_invitation"}]`, `"actions":[{"kind":"deny_invitation"},{"kind":"challenge"},{"kind":"score","score":1},{"kind":"score","score":2},{"kind":"score","score":3}]`, 1)
		}},
		{"reject combined with another action", func(p string) string {
			return strings.Replace(p, `"actions":[{"kind":"deny_invitation"}]`, `"actions":[{"kind":"reject"},{"kind":"score","score":3}]`, 1)
		}},
		{"a duplicate action", func(p string) string {
			return strings.Replace(p, `"actions":[{"kind":"deny_invitation"}]`, `"actions":[{"kind":"score","score":1},{"kind":"score","score":2}]`, 1)
		}},
		{"a challenge on an OAuth rule", func(p string) string {
			return strings.Replace(strings.Replace(p, `"scope":"register"`, `"scope":"oauth_register"`, 1), `"kind":"deny_invitation"`, `"kind":"challenge"`, 1)
		}},
		{"points below one", func(p string) string {
			return strings.Replace(p, `"kind":"deny_invitation"`, `"kind":"score","score":0`, 1)
		}},
		{"points above one hundred", func(p string) string {
			return strings.Replace(p, `"kind":"deny_invitation"`, `"kind":"score","score":101`, 1)
		}},
		{"points on an action that adds none", func(p string) string {
			return strings.Replace(p, `"kind":"deny_invitation"`, `"kind":"challenge","score":3`, 1)
		}},
		{"an id longer than forty characters", func(p string) string {
			return strings.Replace(p, `"id":"limit-rule"`, `"id":"`+strings.Repeat("a", 41)+`"`, 1)
		}},
		{"an id with uppercase letters", func(p string) string { return strings.Replace(p, `"id":"limit-rule"`, `"id":"LimitRule"`, 1) }},
		{"a name longer than eighty characters", func(p string) string {
			return strings.Replace(p, `"name":"Limit rule"`, `"name":"`+strings.Repeat("名", 81)+`"`, 1)
		}},
		{"a blank name", func(p string) string { return strings.Replace(p, `"name":"Limit rule"`, `"name":"  "`, 1) }},
		{"text longer than 256 bytes", func(p string) string {
			return strings.Replace(p, `"value":"curl"`, `"value":"`+strings.Repeat("é", 129)+`"`, 1)
		}},
		{"empty text", func(p string) string { return strings.Replace(p, `"value":"curl"`, `"value":""`, 1) }},
		{"a negative number", func(p string) string {
			return strings.Replace(p, condition, `{"kind":"compare","field":"builtin_score","op":"gte","value":-1}`, 1)
		}},
		{"a fractional number", func(p string) string {
			return strings.Replace(p, condition, `{"kind":"compare","field":"builtin_score","op":"gte","value":1.5}`, 1)
		}},
		{"a number beyond the safe range", func(p string) string {
			return strings.Replace(p, condition, `{"kind":"compare","field":"builtin_score","op":"gte","value":9007199254740992}`, 1)
		}},
		{"an operator the field does not support", func(p string) string {
			return strings.Replace(p, `"field":"user_agent","op":"eq"`, `"field":"ip_prefix","op":"contains"`, 1)
		}},
		{"an unknown operator", func(p string) string { return strings.Replace(p, `"op":"eq"`, `"op":"matches"`, 1) }},
		{"an unknown field", func(p string) string { return strings.Replace(p, `"field":"user_agent"`, `"field":"password"`, 1) }},
		{"the honeypot on an OAuth rule", func(p string) string {
			return strings.Replace(strings.Replace(p, `"scope":"register"`, `"scope":"oauth_register"`, 1), condition, `{"kind":"compare","field":"honeypot_filled","op":"eq","value":true}`, 1)
		}},
		{"the verification age outside registration", func(p string) string {
			return strings.Replace(strings.Replace(p, `"scope":"register"`, `"scope":"verification"`, 1), condition, `{"kind":"compare","field":"verification_age_seconds","op":"lt","value":5}`, 1)
		}},
		{"a group with one condition", func(p string) string {
			return strings.Replace(p, condition, `{"kind":"all","children":[`+condition+`]}`, 1)
		}},
		{"a group that carries a field", func(p string) string {
			return strings.Replace(p, condition, `{"kind":"not","children":[`+condition+`],"field":"user_agent"}`, 1)
		}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			_, err := registrationrule.Compile(tc.mutate(base))
			require.Error(t, err)
		})
	}
	t.Run("fifty rules are accepted and fifty-one are not", func(t *testing.T) {
		for _, count := range []int{50, 51} {
			rules := make([]string, count)
			for i := range count {
				rules[i] = strings.Replace(rule, `"id":"limit-rule"`, fmt.Sprintf(`"id":"rule-%d"`, i), 1)
			}
			_, err := registrationrule.Compile(`{"version":1,"enabled":true,"mode":"monitor","rules":[` + strings.Join(rules, ",") + `]}`)
			if count == 50 {
				require.NoError(t, err)
			} else {
				require.Error(t, err)
			}
		}
	})
}

func TestCustomRuleSaveReturnsConflictForAStaleRevision(t *testing.T) {
	customRulesFixture(t)
	document := ruleDocument(t, "monitor", "reject")
	_, err := model.SaveCustomRules(document, model.CurrentCustomRules().Revision)
	require.NoError(t, err)
	payload, err := common.Marshal(map[string]any{"document": document, "revision": strings.Repeat("0", 64)})
	require.NoError(t, err)
	response := httptest.NewRecorder()
	ctx, _ := gin.CreateTestContext(response)
	ctx.Set("role", common.RoleRootUser)
	ctx.Request = httptest.NewRequest(http.MethodPut, "/api/option/custom_rules", strings.NewReader(string(payload)))
	SaveCustomRules(ctx)
	assert.Equal(t, http.StatusConflict, response.Code)
	assert.Contains(t, response.Body.String(), "Rules changed elsewhere. Reload before saving.")
}

func TestCustomRulesDatabaseMatrix(t *testing.T) {
	for _, dialect := range []string{"sqlite", "mysql", "postgres"} {
		t.Run(dialect, func(t *testing.T) {
			customRulesFixture(t)
			var dialector gorm.Dialector
			switch dialect {
			case "sqlite":
				dialector = sqlite.Open(filepath.Join(t.TempDir(), "custom-rules.db"))
			case "mysql":
				dsn := os.Getenv("TEST_MYSQL_DSN")
				if dsn == "" {
					t.Skip("TEST_MYSQL_DSN is not configured")
				}
				dialector = mysql.Open(dsn)
			case "postgres":
				dsn := os.Getenv("TEST_POSTGRES_DSN")
				if dsn == "" {
					t.Skip("TEST_POSTGRES_DSN is not configured")
				}
				dialector = postgres.Open(dsn)
			}
			database, err := gorm.Open(dialector, &gorm.Config{})
			require.NoError(t, err)
			previousDB := model.DB
			previousMain, previousLog := common.MainDatabaseType(), common.LogDatabaseType()
			model.DB = database
			// Row locks and dialect branches follow the engine under test.
			switch dialect {
			case "mysql":
				common.SetDatabaseTypes(common.DatabaseTypeMySQL, common.DatabaseTypeMySQL)
			case "postgres":
				common.SetDatabaseTypes(common.DatabaseTypePostgreSQL, common.DatabaseTypePostgreSQL)
			}
			t.Cleanup(func() {
				model.DB = previousDB
				common.SetDatabaseTypes(previousMain, previousLog)
				sqlDB, err := database.DB()
				require.NoError(t, err)
				require.NoError(t, sqlDB.Close())
			})
			require.NoError(t, database.AutoMigrate(&model.Option{}, &model.SystemTask{}, &model.RegistrationAbuseEvent{}))
			require.NoError(t, database.Where(map[string]any{"key": registrationrule.OptionKey}).Delete(&model.Option{}).Error)
			require.NoError(t, database.Where("action = ?", "custom_rule").Delete(&model.RegistrationAbuseEvent{}).Error)
			var version string
			query := "SELECT version()"
			if dialect == "sqlite" {
				query = "SELECT sqlite_version()"
			}
			require.NoError(t, database.Raw(query).Scan(&version).Error)
			t.Log("database version:", version)
			// Load the default revision from a fresh database via the same canonical bytes.
			initial, _ := model.ParseCustomRuleDocument(`{"policy":` + registrationrule.DefaultPolicy + `,"layout":{}}`)
			document := ruleDocument(t, "monitor", "reject")
			saved, err := model.SaveCustomRules(document, initial.Revision)
			require.NoError(t, err)
			_, err = model.SaveCustomRules(document, initial.Revision)
			require.ErrorIs(t, err, model.ErrCustomRuleConflict)
			require.NoError(t, model.LoadOptionsFromDatabase())
			require.NoError(t, model.LoadOptionsFromDatabase())
			assert.Equal(t, saved.Revision, model.CurrentCustomRules().Revision)
			_, err = model.SaveCustomRules(document, saved.Revision)
			require.NoError(t, err, "saving identical content is idempotent")
			document.Policy.Mode = "enforce"
			next, err := model.SaveCustomRules(document, saved.Revision)
			require.NoError(t, err)
			assert.NotEqual(t, saved.Revision, next.Revision)
			var row model.Option
			require.NoError(t, database.Where(&model.Option{Key: registrationrule.OptionKey}).First(&row).Error)
			parsed, err := model.ParseCustomRuleDocument(row.Value)
			require.NoError(t, err)
			assert.True(t, parsed.Compiled.Evaluate("register", map[string]any{"email_domain": "example.com"}).Reject)
			// Rule hit rows are written in one statement on every engine.
			event := model.RegistrationAbuseEvent{Action: "register", Outcome: "registered", InviterID: 7, CreatedAt: common.GetTimestamp()}
			decision := service.RegistrationDecision{CustomRules: &registrationrule.Result{
				Mode:  "enforce",
				Rules: []registrationrule.RuleResult{{ID: "test-rule", Matched: true}, {ID: "other-rule", Matched: true}, {ID: "idle-rule"}},
			}, CustomRuleRevision: next.Revision}
			recordRegistrationAbuseEvent(&event, decision)
			var hits []model.RegistrationAbuseEvent
			require.NoError(t, database.Where("action = ?", "custom_rule").Order("reason").Find(&hits).Error)
			require.Len(t, hits, 2, "only matched rules are stored")
			for i, id := range []string{"other-rule", "test-rule"} {
				assert.Equal(t, id+"@"+next.Revision[:12], hits[i].Reason)
				assert.Equal(t, "enforce", hits[i].Outcome)
				assert.Equal(t, 7, hits[i].InviterID)
				assert.Equal(t, event.CreatedAt, hits[i].CreatedAt)
			}
			require.NoError(t, database.Where("action IN ?", []string{"custom_rule", "register"}).Delete(&model.RegistrationAbuseEvent{}).Error)
			require.NoError(t, database.Where(map[string]any{"key": registrationrule.OptionKey}).Delete(&model.Option{}).Error)
		})
	}
}
