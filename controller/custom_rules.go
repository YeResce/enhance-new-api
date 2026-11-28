package controller

import (
	"errors"
	"math"
	"net/http"
	"slices"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting/registrationrule"
	"github.com/gin-gonic/gin"
)

func GetCustomRules(c *gin.Context) {
	if c.GetInt("role") != common.RoleRootUser {
		common.ApiErrorT(c, "Unauthorized, insufficient privileges")
		return
	}
	state := model.CurrentCustomRules()
	common.ApiSuccess(c, gin.H{"document": state.Document, "revision": state.Revision, "load_error": state.LoadError != nil, "fields": registrationrule.Fields()})
}

func SaveCustomRules(c *gin.Context) {
	if c.GetInt("role") != common.RoleRootUser {
		common.ApiErrorT(c, "Unauthorized, insufficient privileges")
		return
	}
	var request struct {
		Document common.RawMessage `json:"document"`
		Revision string            `json:"revision"`
	}
	if common.DecodeJsonBody(http.MaxBytesReader(c.Writer, c.Request.Body, registrationrule.MaxBytes), &request) != nil || len(request.Revision) != 64 {
		common.ApiErrorT(c, "Invalid parameters")
		return
	}
	parsed, err := model.ParseCustomRuleDocument(string(request.Document))
	if err != nil {
		common.ApiError(c, err)
		return
	}
	state, err := model.SaveCustomRules(parsed.Document, request.Revision)
	if err != nil {
		if errors.Is(err, model.ErrCustomRuleConflict) {
			common.ApiErrorStatus(c, http.StatusConflict, err)
			return
		}
		var message *common.Message
		if errors.As(err, &message) {
			common.ApiError(c, err)
		} else {
			common.SysError(common.LogText("custom rules save failed: %s", err.Error()))
			common.ApiErrorT(c, "Database error, please contact the administrator")
		}
		return
	}
	model.RecordOperationAuditLog(c.GetInt("id"), common.RoleRootUser, "Custom rules updated", c.ClientIP(), "custom_rules.updated", map[string]any{"revision": state.Revision, "enabled": state.Document.Policy.Enabled, "mode": state.Document.Policy.Mode, "rule_count": len(state.Document.Policy.Rules)}, nil, nil, c)
	common.ApiSuccess(c, gin.H{"document": state.Document, "revision": state.Revision, "load_error": false})
}

// PreviewCustomRules has no registration, verification, rate-limit or settlement
// side effects. Historical previews use saved metadata only, never guessed facts.
func PreviewCustomRules(c *gin.Context) {
	if c.GetInt("role") != common.RoleRootUser {
		common.ApiErrorT(c, "Unauthorized, insufficient privileges")
		return
	}
	var request struct {
		Document common.RawMessage `json:"document"`
		Scope    string            `json:"scope"`
		Facts    map[string]any    `json:"facts"`
		EventID  int               `json:"event_id"`
	}
	if common.DecodeJsonBody(http.MaxBytesReader(c.Writer, c.Request.Body, registrationrule.MaxBytes), &request) != nil || !slices.Contains([]string{"register", "verification", "oauth_register"}, request.Scope) {
		common.ApiErrorT(c, "Invalid parameters")
		return
	}
	if request.EventID < 0 {
		common.ApiErrorT(c, "Invalid parameters")
		return
	}
	state, err := model.ParseCustomRuleDocument(string(request.Document))
	if err != nil {
		common.ApiError(c, err)
		return
	}
	policy := state.Document.Policy
	policy.Enabled = true
	raw, err := common.Marshal(policy)
	if err != nil {
		common.ApiErrorT(c, "Invalid parameters")
		return
	}
	compiled, err := registrationrule.Compile(string(raw))
	if err != nil {
		common.ApiErrorT(c, "Invalid parameters")
		return
	}
	facts := request.Facts
	if request.EventID > 0 {
		var event model.RegistrationAbuseEvent
		if err := model.DB.First(&event, request.EventID).Error; err != nil {
			common.ApiErrorT(c, "Invalid parameters")
			return
		}
		facts = map[string]any{"ip": event.IP, "ip_prefix": event.IPPrefix, "user_agent": event.UserAgent, "email_domain": event.EmailDomain, "fingerprint": event.Fingerprint, "fingerprint_present": event.Fingerprint != ""}
	}
	if len(facts) > len(registrationrule.Fields()) {
		common.ApiErrorT(c, "Invalid parameters")
		return
	}
	for key, value := range facts {
		index := slices.IndexFunc(registrationrule.Fields(), func(field registrationrule.Field) bool { return field.Name == key })
		if index < 0 {
			common.ApiErrorT(c, "Invalid parameters")
			return
		}
		field := registrationrule.Fields()[index]
		valid := value == nil
		switch v := value.(type) {
		case bool:
			valid = field.Type == "boolean"
		case float64:
			valid = field.Type == "number" && v >= 0 && v <= 9007199254740991 && v == math.Trunc(v)
		case string:
			valid = (field.Type == "text" || field.Type == "ip") && len(v) <= 512
		}
		if !valid {
			common.ApiErrorT(c, "Invalid parameters")
			return
		}
	}
	common.ApiSuccess(c, compiled.Evaluate(request.Scope, facts))
}
