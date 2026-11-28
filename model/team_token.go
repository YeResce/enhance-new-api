package model

import (
	"errors"

	"github.com/QuantumNous/new-api/common"
)

// Team keys (TEAM_SUBSCRIPTION_PLAN.md §4.9): created by managers with
// manage_keys, attributed to one member; the quota engine bills the team
// buckets, never the member's personal wallet. Keys default to unlimited
// per-key quota — the buckets, member caps and model scopes control access.

var (
	ErrTeamTokenNotFound = errors.New("team token not found")
	ErrTeamTokenReveal   = errors.New("only the owning member can view the full key")
)

// CreateTeamToken validates the plan/membership rules and creates a team key.
func CreateTeamToken(teamId int, creatorId int, ownerUserId int, name string, group string, modelLimits []string, expiredTime int64) (*Token, string, error) {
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
	if group == "" {
		return nil, "", common.NewMessage("Team key group is required")
	}
	if _, ok := runtime.Snapshot.GroupRatios[group]; !ok {
		return nil, "", common.NewMessage("Team key group is not included in the plan")
	}
	if len(name) > 50 {
		return nil, "", common.NewMessage("Token name is too long")
	}

	member, err := GetTeamMemberByUserId(ownerUserId)
	if err != nil {
		return nil, "", common.NewMessage("Token owner is not a team member")
	}
	if member.TeamId != teamId || member.Status != TeamMemberStatusActive {
		return nil, "", common.NewMessage("Token owner is not an active team member")
	}

	// Per-member key limit from the plan snapshot (§4.9, default 20).
	var keyCount int64
	if err := DB.Model(&Token{}).
		Where("team_id = ? AND user_id = ? AND status = ?", teamId, ownerUserId, common.TokenStatusEnabled).
		Count(&keyCount).Error; err != nil {
		return nil, "", err
	}
	if runtime.Snapshot.MaxKeysPerMember > 0 && int(keyCount) >= runtime.Snapshot.MaxKeysPerMember {
		return nil, "", common.NewMessage("Team key limit reached for this member")
	}

	key, err := common.GenerateKey()
	if err != nil {
		return nil, "", err
	}
	token := &Token{
		UserId:              ownerUserId,
		Key:                 key,
		Status:              common.TokenStatusEnabled,
		Name:                name,
		CreatedTime:         common.GetTimestamp(),
		AccessedTime:        common.GetTimestamp(),
		ExpiredTime:         expiredTime,
		UnlimitedQuota:      true,
		Group:               group,
		ModelLimits:         joinModelLimits(modelLimits),
		TeamId:              teamId,
		TeamCreatedBy:       creatorId,
		AllowUserQuotaQuery: false,
	}
	if err := token.Insert(); err != nil {
		return nil, "", err
	}
	InsertTeamAuditLog(&TeamAuditLog{
		TeamId: teamId, ActorId: creatorId, Action: "token.create",
		TargetType: "token", TargetId: token.Id,
		Detail: group,
	})
	return token, key, nil
}

func joinModelLimits(models []string) string {
	if len(models) == 0 {
		return ""
	}
	result := ""
	for i, m := range models {
		if i > 0 {
			result += ","
		}
		result += m
	}
	return result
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
