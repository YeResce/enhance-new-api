package model

import (
	"errors"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
)

// Team keys (TEAM_SUBSCRIPTION_PLAN.md §4.9): created by managers with
// manage_keys, attributed to one member; the quota engine bills the team
// buckets, never the member's personal wallet. Keys default to unlimited
// per-key quota — the buckets, member caps and model scopes control access.

var (
	ErrTeamTokenNotFound = errors.New("team token not found")
	ErrTeamTokenReveal   = errors.New("only the owning member can view the full key")
)

type TeamTokenOptions struct {
	Name                string   `json:"name"`
	Group               string   `json:"group"`
	ModelLimits         []string `json:"model_limits"`
	ExpiredTime         int64    `json:"expired_time"`
	RemainQuota         int      `json:"remain_quota"`
	UnlimitedQuota      *bool    `json:"unlimited_quota"`
	AllowIps            string   `json:"allow_ips"`
	AllowTeamQuotaQuery bool     `json:"allow_team_quota_query"`
	AutoGroups          []string `json:"auto_groups"`
	CrossGroupRetry     bool     `json:"cross_group_retry"`
}

// FilterTeamAutoGroups preserves routing order within the current plan.
func FilterTeamAutoGroups(groupRatios map[string]float64, groups []string) []string {
	filtered := make([]string, 0, len(groups))
	seen := make(map[string]bool, len(groups))
	for _, group := range groups {
		if _, allowed := groupRatios[group]; allowed && group != "" && group != "auto" && !seen[group] {
			filtered = append(filtered, group)
			seen[group] = true
		}
	}
	return filtered
}

// CreateTeamToken validates the plan/membership rules and creates a team key.
func CreateTeamToken(teamId int, creatorId int, ownerUserId int, options TeamTokenOptions) (*Token, string, error) {
	runtime, err := GetTeamRuntimeById(teamId)
	if err != nil {
		return nil, "", err
	}
	if runtime.Team.Status != TeamStatusActive {
		return nil, "", common.NewMessage("Team is not active")
	}
	if runtime.Subscription == nil || runtime.Subscription.Status != TeamSubscriptionStatusActive {
		return nil, "", common.NewMessage("Team subscription is not active")
	}
	if runtime.Snapshot == nil {
		return nil, "", common.NewMessage("Team plan snapshot is missing")
	}
	if options.Group == "" {
		return nil, "", common.NewMessage("Team key group is required")
	}
	if _, ok := runtime.Snapshot.GroupRatios[options.Group]; !ok && options.Group != "auto" {
		return nil, "", common.NewMessage("Team key group is not included in the plan")
	}
	if len(options.Name) > 50 {
		return nil, "", common.NewMessage("Token name is too long")
	}

	key, err := common.GenerateKey()
	if err != nil {
		return nil, "", err
	}
	limits := strings.Join(options.ModelLimits, ",")
	now := common.GetTimestamp()
	expiry := options.ExpiredTime
	if expiry == 0 {
		expiry = -1
	}
	token := &Token{
		UserId:              ownerUserId,
		Key:                 key,
		Status:              common.TokenStatusEnabled,
		Name:                options.Name,
		CreatedTime:         now,
		AccessedTime:        now,
		ExpiredTime:         expiry,
		UnlimitedQuota:      options.UnlimitedQuota == nil || *options.UnlimitedQuota,
		Group:               options.Group,
		ModelLimitsEnabled:  limits != "",
		ModelLimits:         limits,
		TeamId:              teamId,
		TeamCreatedBy:       creatorId,
		AllowUserQuotaQuery: options.AllowTeamQuotaQuery,
	}
	if !token.UnlimitedQuota {
		token.RemainQuota = options.RemainQuota
	}
	if options.AllowIps != "" {
		token.AllowIps = &options.AllowIps
	}
	if options.Group == "auto" {
		token.CrossGroupRetry = options.CrossGroupRetry
		if err := token.SetAutoGroups(options.AutoGroups); err != nil {
			return nil, "", err
		}
	}
	if err := DB.Transaction(func(tx *gorm.DB) error {
		var member TeamMember
		err := lockForUpdate(tx).First(&member, "team_id = ? AND user_id = ?", teamId, ownerUserId).Error
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return common.NewMessage("Token owner is not a team member")
		}
		if err != nil {
			return err
		}
		if !member.CanCall() {
			return common.NewMessage("Token owner is not an active team member")
		}
		if limit := runtime.Snapshot.MaxKeysPerMember; limit > 0 {
			var keyCount int64
			if err := tx.Model(&Token{}).
				Where("team_id = ? AND user_id = ? AND status = ?", teamId, ownerUserId, common.TokenStatusEnabled).
				Count(&keyCount).Error; err != nil {
				return err
			}
			if keyCount >= int64(limit) {
				return common.NewMessage("Team key limit reached for this member")
			}
		}
		return tx.Create(token).Error
	}); err != nil {
		return nil, "", err
	}
	InsertTeamAuditLog(&TeamAuditLog{
		TeamId: teamId, ActorId: creatorId, Action: "token.create",
		TargetType: "token", TargetId: token.Id,
		Detail: options.Group,
	})
	return token, key, nil
}

// ListTeamTokens returns the team's keys; the caller controls which fields to
// expose. Keys are masked; only RevealTeamToken returns plaintext.
func ListTeamTokens(teamId int) ([]*Token, error) {
	var tokens []*Token
	if err := DB.Where("team_id = ?", teamId).Order("id desc").Find(&tokens).Error; err != nil {
		return nil, err
	}
	for _, token := range tokens {
		token.Key = MaskTokenKey(token.Key)
	}
	return tokens, nil
}

// ListSelfTeamTokens returns the caller's own team keys, masked.
func ListSelfTeamTokens(teamId int, userId int) ([]*Token, error) {
	var tokens []*Token
	if err := DB.Where("team_id = ? AND user_id = ?", teamId, userId).
		Order("id desc").Find(&tokens).Error; err != nil {
		return nil, err
	}
	for _, token := range tokens {
		token.Key = MaskTokenKey(token.Key)
	}
	return tokens, nil
}

// RevealTeamToken returns the plaintext key to its owning member only (§16
// item 10); administrators see the masked value only.
func RevealTeamToken(teamId int, tokenId int, requesterId int) (string, error) {
	token, err := GetTokenById(tokenId)
	if err != nil {
		return "", ErrTeamTokenNotFound
	}
	if token.TeamId != teamId {
		return "", ErrTeamTokenNotFound
	}
	if token.UserId != requesterId {
		return "", ErrTeamTokenReveal
	}
	return token.Key, nil
}

// RevokeTeamToken disables a team key; managers revoke any key, members only
// their own.
func RevokeTeamToken(teamId int, tokenId int, requesterId int, isManager bool) error {
	token, err := GetTokenById(tokenId)
	if err != nil {
		return ErrTeamTokenNotFound
	}
	if token.TeamId != teamId {
		return ErrTeamTokenNotFound
	}
	if !isManager && token.UserId != requesterId {
		return common.NewMessage("You can only revoke your own team keys")
	}
	token.Status = common.TokenStatusDisabled
	if err := token.Update(); err != nil {
		return err
	}
	InsertTeamAuditLog(&TeamAuditLog{
		TeamId: teamId, ActorId: requesterId, Action: "token.revoke",
		TargetType: "token", TargetId: token.Id,
	})
	return nil
}

// CountTeamTokens returns the number of enabled keys in the team.
func CountTeamTokens(teamId int) (int64, error) {
	var count int64
	err := DB.Model(&Token{}).
		Where("team_id = ? AND status = ?", teamId, common.TokenStatusEnabled).
		Count(&count).Error
	return count, err
}
