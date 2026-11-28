package controller

import (
	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/gin-gonic/gin"
)

type CreateTeamTokenRequest struct {
	Name        string   `json:"name"`
	OwnerUserId int      `json:"owner_user_id"`
	Group       string   `json:"group"`
	ModelLimits []string `json:"model_limits"`
	ExpiredTime int64    `json:"expired_time"`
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
	token, key, err := model.CreateTeamToken(
		runtime.Team.Id, runtime.Member.UserId, req.OwnerUserId,
		req.Name, req.Group, req.ModelLimits, req.ExpiredTime)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	masked := *token
	masked.Key = model.MaskTokenKey(token.Key)
	common.ApiSuccess(c, gin.H{"token": &masked, "key": key})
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
