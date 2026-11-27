package controller

import (
	"fmt"
	"net/http"
	"slices"
	"strconv"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"gorm.io/gorm/clause"
)

const registrationFailure = "Registration failed, please try again later"

// checkRegistrationAbuse is shared by both anonymous form endpoints and new
// OAuth accounts. Callers retain the event until completion to audit outcome.
func checkRegistrationAbuse(c *gin.Context, event *model.RegistrationAbuseEvent, honeypot string, oauth bool) (service.RegistrationDecision, bool) {
	cfg := operation_setting.GetRegistrationAbuseSetting()
	decision := service.RegistrationDecision{}
	if !cfg.Enabled {
		if !oauth && common.TurnstileCheckEnabled && service.VerifyRegistrationTurnstile(c.Request.Context(), c.Query("turnstile"), c.ClientIP(), c.Request.Host) != nil {
			common.ApiErrorStatus(c, http.StatusOK, common.NewMessage("Please complete the security check"), gin.H{"code": "REGISTRATION_CHALLENGE_REQUIRED"})
			return decision, false
		}
		return decision, true
	}
	if !oauth && cfg.HoneypotEnabled && honeypot != "" {
		runes := []rune(honeypot)
		event.HoneypotPreview = string(runes[:min(len(runes), 128)])
	}
	if cfg.RateLimitEnabled {
		dimensions := []struct {
			name, value string
			limit       int
			duration    int64
		}{
			{"ip_hour", event.IP, cfg.IPHourly, 3600}, {"ip_day", event.IP, cfg.IPDaily, 86400},
			{"subnet", event.IPPrefix, cfg.SubnetHourly, 3600}, {"device", event.Fingerprint, cfg.DeviceDaily, 86400},
			{"domain", event.EmailDomain, cfg.DomainHourly, 3600},
		}
		for _, dimension := range dimensions {
			if dimension.value == "" {
				continue
			}
			key := fmt.Sprintf("%s:%s:%s", event.Action, dimension.name, dimension.value)
			allowed, err := middleware.TakeRegistrationRateLimit(c.Request.Context(), key, dimension.limit, dimension.duration)
			if err != nil || !allowed {
				event.Outcome, event.Reason = "rejected", "rate_limit"
				if !oauth {
					common.ApiErrorT(c, registrationFailure)
				}
				return decision, false
			}
		}
	}
	var err error
	decision, err = service.EvaluateRegistrationRisk(*event, honeypot, oauth)
	if err != nil {
		event.Outcome, event.Reason = "rejected", "unavailable"
		common.SysError(common.LogText("registration abuse evaluation failed: %s", err.Error()))
		if !oauth {
			common.ApiErrorT(c, registrationFailure)
		}
		return decision, false
	}
	event.RiskScore, event.Reason = decision.Score, decision.Reason
	if decision.Reject {
		event.Outcome = "rejected"
		if !oauth {
			common.ApiErrorT(c, registrationFailure)
		}
		return decision, false
	}
	if !oauth && (common.TurnstileCheckEnabled || decision.RequireTurnstile) {
		if common.TurnstileSiteKey == "" || common.TurnstileSecretKey == "" {
			event.Outcome, event.Reason = "rejected", "unavailable"
			common.ApiErrorT(c, registrationFailure)
			return decision, false
		}
		if err := service.VerifyRegistrationTurnstile(c.Request.Context(), c.Query("turnstile"), c.ClientIP(), c.Request.Host); err != nil {
			event.Outcome = "challenged"
			if event.Reason == "" {
				event.Reason = "turnstile"
			}
			common.ApiErrorStatus(c, http.StatusOK, common.NewMessage("Please complete the security check"), gin.H{"code": "REGISTRATION_CHALLENGE_REQUIRED"})
			return decision, false
		}
	}
	return decision, true
}

// recordRegistrationAbuseEvent stores the request audit once its outcome is
// known, followed by one row per matched custom rule. Writing the rule rows
// here keeps the inviter and user linkage of the main row.
func recordRegistrationAbuseEvent(event *model.RegistrationAbuseEvent, decision service.RegistrationDecision) {
	if !operation_setting.GetRegistrationAbuseSetting().Enabled {
		return
	}
	if event.Outcome == "" {
		event.Outcome = "failed"
	}
	if err := model.DB.Create(event).Error; err != nil {
		common.SysError(common.LogText("registration abuse audit failed: %s", err.Error()))
		return
	}
	if decision.CustomRules != nil {
		rows := make([]model.RegistrationAbuseEvent, 0, len(decision.CustomRules.Rules))
		for _, hit := range decision.CustomRules.Rules {
			if !hit.Matched {
				continue
			}
			entry := *event
			entry.ID = 0
			entry.Action = "custom_rule"
			entry.Reason = hit.ID + "@" + decision.CustomRuleRevision[:12]
			entry.Outcome = decision.CustomRules.Mode
			rows = append(rows, entry)
		}
		if len(rows) > 0 {
			if err := model.DB.Create(&rows).Error; err != nil {
				common.SysError(common.LogText("custom rule audit failed: %s", err.Error()))
			}
		}
	}
	if event.Reason == "honeypot" {
		if err := model.RecordRegistrationCandidate(*event, operation_setting.GetRegistrationAbuseSetting().CandidateHits); err != nil {
			common.SysError(common.LogText("registration abuse candidate update failed: %s", err.Error()))
		}
	}
}

func registrationAbuseFilter(c *gin.Context) (model.RegistrationAbuseFilter, bool) {
	filter := model.RegistrationAbuseFilter{Status: c.Query("status"), Fingerprint: c.Query("fingerprint"), IPPrefix: c.Query("ip_prefix"), Action: c.Query("action")}
	if value := c.Query("inviter_id"); value != "" {
		id, err := strconv.Atoi(value)
		if err != nil || id <= 0 {
			common.ApiErrorT(c, "Invalid parameters")
			return filter, false
		}
		filter.InviterID = id
	}
	if filter.Fingerprint != "" {
		normalized, err := model.NormalizeRegistrationBlock("fingerprint", filter.Fingerprint)
		if err != nil {
			common.ApiErrorT(c, "Invalid parameters")
			return filter, false
		}
		filter.Fingerprint = normalized
	}
	if filter.IPPrefix != "" {
		normalized, err := model.NormalizeRegistrationBlock("ip_prefix", filter.IPPrefix)
		if err != nil {
			common.ApiErrorT(c, "Invalid parameters")
			return filter, false
		}
		filter.IPPrefix = normalized
	}
	if len(filter.Status) > 32 || len(filter.Action) > 32 {
		common.ApiErrorT(c, "Invalid parameters")
		return filter, false
	}
	return filter, true
}

func AdminListInviteRewards(c *gin.Context) {
	if c.GetInt("role") != common.RoleRootUser {
		common.ApiErrorT(c, "Unauthorized, insufficient privileges")
		return
	}
	filter, ok := registrationAbuseFilter(c)
	if !ok {
		return
	}
	page := common.GetPageQuery(c)
	rows, count, err := model.ListInviteRewards(filter, page)
	if err != nil {
		common.ApiErrorT(c, "Database error, please contact the administrator")
		return
	}
	page.SetTotal(int(count))
	page.SetItems(rows)
	common.ApiSuccess(c, page)
}

func AdminListRegistrationEvents(c *gin.Context) {
	if c.GetInt("role") != common.RoleRootUser {
		common.ApiErrorT(c, "Unauthorized, insufficient privileges")
		return
	}
	filter, ok := registrationAbuseFilter(c)
	if !ok {
		return
	}
	page := common.GetPageQuery(c)
	rows, count, err := model.ListRegistrationAbuseEvents(filter, page)
	if err != nil {
		common.ApiErrorT(c, "Database error, please contact the administrator")
		return
	}
	page.SetTotal(int(count))
	page.SetItems(rows)
	common.ApiSuccess(c, page)
}

func AdminBatchInviteRewards(c *gin.Context) {
	var request struct {
		IDs    []int  `json:"ids"`
		Action string `json:"action"`
	}
	if c.GetInt("role") != common.RoleRootUser {
		common.ApiErrorT(c, "Unauthorized, insufficient privileges")
		return
	}
	if common.DecodeJson(c.Request.Body, &request) != nil || len(request.IDs) == 0 || len(request.IDs) > 100 || !slices.Contains([]string{"revoke", "ban"}, request.Action) {
		common.ApiErrorT(c, "Invalid parameters")
		return
	}
	for _, id := range request.IDs {
		if id <= 0 {
			common.ApiErrorT(c, "Invalid parameters")
			return
		}
	}
	slices.Sort(request.IDs)
	request.IDs = slices.Compact(request.IDs)
	var count int64
	if err := model.DB.Model(&model.InviteReward{}).Where("id IN ?", request.IDs).Count(&count).Error; err != nil || int(count) != len(request.IDs) {
		common.ApiErrorT(c, "Invalid parameters")
		return
	}
	if request.Action == "ban" {
		if err := model.BanInviteRewardUsers(request.IDs); err != nil {
			common.ApiErrorT(c, "Operation failed, please try again")
			return
		}
	} else {
		for _, id := range request.IDs {
			if err := model.RevokeInviteReward(id, "admin"); err != nil {
				common.ApiErrorT(c, "Operation failed, please try again")
				return
			}
		}
	}
	model.RecordOperationAuditLog(c.GetInt("id"), common.RoleRootUser, "Invitation rewards updated", c.ClientIP(), "invite_reward.batch", map[string]any{"ids": request.IDs, "action": request.Action}, nil, nil, c)
	common.ApiSuccess(c, nil)
}

func AdminRegistrationBlocks(c *gin.Context) {
	if c.GetInt("role") != common.RoleRootUser {
		common.ApiErrorT(c, "Unauthorized, insufficient privileges")
		return
	}
	if c.Request.Method == http.MethodGet {
		page := common.GetPageQuery(c)
		query := model.DB.Model(&model.RegistrationAbuseBlock{})
		if state := c.Query("state"); state != "" {
			query = query.Where("state = ?", state)
		}
		var count int64
		var rows []model.RegistrationAbuseBlock
		if query.Count(&count).Error != nil || query.Order("id desc").Limit(min(page.GetPageSize(), 100)).Offset(page.GetStartIdx()).Find(&rows).Error != nil {
			common.ApiErrorT(c, "Database error, please contact the administrator")
			return
		}
		page.SetTotal(int(count))
		page.SetItems(rows)
		common.ApiSuccess(c, page)
		return
	}
	if c.GetInt("role") != common.RoleRootUser {
		common.ApiErrorT(c, "Unauthorized, insufficient privileges")
		return
	}
	var request struct {
		Kind  string `json:"kind"`
		Value string `json:"value"`
		State string `json:"state"`
	}
	if common.DecodeJson(c.Request.Body, &request) != nil || !slices.Contains([]string{"blocked", "candidate", "removed"}, request.State) {
		common.ApiErrorT(c, "Invalid parameters")
		return
	}
	value, err := model.NormalizeRegistrationBlock(request.Kind, strings.TrimSpace(request.Value))
	if err != nil {
		common.ApiErrorT(c, "Invalid parameters")
		return
	}
	row := model.RegistrationAbuseBlock{Kind: request.Kind, Value: value, State: request.State}
	if err := model.DB.Clauses(clause.OnConflict{Columns: []clause.Column{{Name: "kind"}, {Name: "value"}}, DoUpdates: clause.AssignmentColumns([]string{"state", "updated_at"})}).Create(&row).Error; err != nil {
		common.ApiErrorT(c, "Database error, please contact the administrator")
		return
	}
	model.RecordOperationAuditLog(c.GetInt("id"), common.RoleRootUser, "Registration blacklist updated", c.ClientIP(), "registration.blacklist", map[string]any{"kind": request.Kind, "value": value, "state": request.State}, nil, nil, c)
	common.ApiSuccess(c, nil)
}
