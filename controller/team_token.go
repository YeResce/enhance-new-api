package controller

import (
	"net"
	"slices"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/logger"
	"github.com/QuantumNous/new-api/model"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/setting"
	"github.com/gin-gonic/gin"
)

type CreateTeamTokenRequest struct {
	model.TeamTokenOptions
	OwnerUserId int `json:"owner_user_id"`
}

// CreateTeamToken creates a team key attributed to one member (§4.9,
// manage_keys).
func CreateTeamToken(c *gin.Context) {
	runtime, ok := requireTeamCapability(c, model.TeamCapabilityManageKeys)
	if !ok {
		return
	}
	var req CreateTeamTokenRequest
	if err := c.ShouldBindJSON(&req); err != nil || req.OwnerUserId <= 0 {
		common.ApiErrorT(c, "Invalid parameters")
		return
	}
	req.Name = strings.TrimSpace(req.Name)
	if req.Name == "" {
		common.ApiErrorT(c, "Please enter a name")
		return
	}
	req.AllowIps = strings.TrimSpace(req.AllowIps)
	for entry := range strings.SplitSeq(req.AllowIps, "\n") {
		entry = strings.TrimSpace(entry)
		if entry == "" || net.ParseIP(entry) != nil {
			continue
		}
		if _, _, err := net.ParseCIDR(entry); err != nil {
			common.ApiErrorT(c, "Invalid IP address or CIDR")
			return
		}
	}
	if req.UnlimitedQuota != nil && !*req.UnlimitedQuota {
		if req.RemainQuota < 0 {
			common.ApiErrorT(c, "Quota value cannot be negative")
			return
		}
		if limit := maxTokenQuota(); req.RemainQuota > limit {
			common.ApiErrorT(c, "Quota value exceeds valid range, maximum is {{max}}", map[string]any{"max": logger.FormatQuota(limit)})
			return
		}
	}
	if runtime.Snapshot != nil {
		plan := relaycommon.TeamPlanInfo{AllowedModels: runtime.Snapshot.AllowedModels}
		for _, name := range req.ModelLimits {
			if name == "" || strings.Contains(name, ",") || !plan.ModelAllowed(name) {
				common.ApiErrorT(c, "Model is not allowed by the team plan")
				return
			}
		}
		if req.Group == "auto" {
			groups := req.AutoGroups
			if len(groups) == 0 {
				groups = setting.GetAutoGroups()
			}
			allowed := model.FilterTeamAutoGroups(runtime.Snapshot.GroupRatios, groups)
			if len(allowed) == 0 || (len(req.AutoGroups) > 0 &&
				(len(groups) > setting.GetMaxTokenAutoGroups() || !slices.Equal(allowed, groups))) {
				common.ApiErrorT(c, "Select valid Auto groups from the team plan")
				return
			}
		}
	}
	token, key, err := model.CreateTeamToken(
		runtime.Team.Id, runtime.Member.UserId, req.OwnerUserId, req.TeamTokenOptions)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	masked := *token
	masked.Key = model.MaskTokenKey(token.Key)
	result := gin.H{"token": &masked}
	if token.UserId == runtime.Member.UserId {
		setAuthNoStore(c)
		result["key"] = key
	}
	common.ApiSuccess(c, result)
}

// ListTeamTokens lists the team's keys: managers see every key, members only
// their own; keys are always masked (§4.9).
func ListTeamTokens(c *gin.Context) {
	runtime, ok := requireTeamCapability(c, "")
	if !ok {
		return
	}
	isManager := runtime.Member.HasCapability(model.TeamCapabilityManageKeys)
	if isManager {
		tokens, err := model.ListTeamTokens(runtime.Team.Id)
		if err != nil {
			common.ApiError(c, err)
			return
		}
		common.ApiSuccess(c, gin.H{"items": tokens, "managed": true})
		return
	}
	tokens, err := model.ListSelfTeamTokens(runtime.Team.Id, runtime.Member.UserId)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, gin.H{"items": tokens, "managed": false})
}

// RevealTeamToken returns the plaintext key to the owning member only
// (§16 item 10); administrators receive an error.
func RevealTeamToken(c *gin.Context) {
	runtime, ok := requireTeamCapability(c, "")
	if !ok {
		return
	}
	tokenId, ok := parseTeamIdParam(c)
	if !ok {
		return
	}
	key, err := model.RevealTeamToken(runtime.Team.Id, tokenId, runtime.Member.UserId)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	setAuthNoStore(c)
	common.ApiSuccess(c, gin.H{"key": key})
}

// RevokeTeamToken disables a key; managers revoke any key, members only their
// own (§9.2).
func RevokeTeamToken(c *gin.Context) {
	runtime, ok := requireTeamCapability(c, "")
	if !ok {
		return
	}
	tokenId, ok := parseTeamIdParam(c)
	if !ok {
		return
	}
	isManager := runtime.Member.HasCapability(model.TeamCapabilityManageKeys)
	if err := model.RevokeTeamToken(runtime.Team.Id, tokenId, runtime.Member.UserId, isManager); err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, nil)
}
