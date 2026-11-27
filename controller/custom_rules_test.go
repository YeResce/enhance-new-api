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
	_, allowed := checkRegistrationAbuse(ctx, &event, "", false)
	assert.False(t, allowed)
	assert.Contains(t, response.Body.String(), registrationFailure)
	assert.NotContains(t, response.Body.String(), "test-rule")
	var count int64
	require.NoError(t, model.DB.Model(&model.RegistrationAbuseEvent{}).Where("action = ?", "custom_rule").Count(&count).Error)
	assert.EqualValues(t, 1, count)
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
	assert.Equal(t, count, after, "preview must not add registration audit events")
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
			model.DB = database
			t.Cleanup(func() {
				model.DB = previousDB
				sqlDB, err := database.DB()
				require.NoError(t, err)
				require.NoError(t, sqlDB.Close())
			})
			require.NoError(t, database.AutoMigrate(&model.Option{}, &model.SystemTask{}))
			require.NoError(t, database.Where(map[string]any{"key": registrationrule.OptionKey}).Delete(&model.Option{}).Error)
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
			require.NoError(t, database.Where(map[string]any{"key": registrationrule.OptionKey}).Delete(&model.Option{}).Error)
		})
	}
}
