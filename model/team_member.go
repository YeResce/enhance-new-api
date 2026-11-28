package model

import (
	"errors"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
)

// TeamMember carries the per-cycle usage counters used for seat release
// thresholds and per-member usage views (TEAM_SUBSCRIPTION_PLAN.md §4.2, §4.6).
type TeamMember struct {
	Id     int `json:"id"`
	TeamId int `json:"team_id" gorm:"index"`

	// A user account can join at most one team.
	UserId int `json:"user_id" gorm:"uniqueIndex"`

	Role   string `json:"role" gorm:"type:varchar(16);not null;default:'member'"`
	Status string `json:"status" gorm:"type:varchar(24);not null;default:'active'"`

	// JSON array of capability strings, empty for plain members.
	Capabilities string `json:"capabilities" gorm:"type:text"`

	// Comma-separated model whitelist; empty inherits the plan scope.
	ModelLimits string `json:"model_limits" gorm:"type:text"`

	// Base quota cap for the member this cycle, 0 = unlimited (shared pool) or
	// full seat allocation (independent mode).
	BaseLimit int64 `json:"base_limit" gorm:"type:bigint;not null;default:0"`

	CycleBaseUsed       int64 `json:"cycle_base_used" gorm:"type:bigint;not null;default:0"`
	CycleAddonUsed      int64 `json:"cycle_addon_used" gorm:"type:bigint;not null;default:0"`
	CycleStandardTokens int64 `json:"cycle_standard_tokens" gorm:"type:bigint;not null;default:0"`
	CycleRequests       int   `json:"cycle_requests" gorm:"type:int;not null;default:0"`
	CycleStart          int64 `json:"cycle_start" gorm:"bigint"`

	JoinedAt    int64 `json:"joined_at" gorm:"bigint"`
	ActivatedAt int64 `json:"activated_at" gorm:"bigint"`

	CreatedAt int64 `json:"created_at" gorm:"bigint"`
	UpdatedAt int64 `json:"updated_at" gorm:"bigint"`
}

func (m *TeamMember) BeforeCreate(tx *gorm.DB) error {
	now := common.GetTimestamp()
	if m.CreatedAt == 0 {
		m.CreatedAt = now
	}
	m.UpdatedAt = now
	return nil
}

func (m *TeamMember) BeforeUpdate(tx *gorm.DB) error {
	m.UpdatedAt = common.GetTimestamp()
	return nil
}

func (m *TeamMember) IsJoined() bool {
	return m.Status == TeamMemberStatusPendingActivation ||
		m.Status == TeamMemberStatusActive ||
		m.Status == TeamMemberStatusSuspended
}

func (m *TeamMember) CanCall() bool {
	return m.Status == TeamMemberStatusActive
}

func GetTeamMemberByUserId(userId int) (*TeamMember, error) {
	if userId <= 0 {
		return nil, ErrTeamMemberNotFound
	}
	var member TeamMember
	if err := DB.First(&member, "user_id = ?", userId).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, ErrTeamMemberNotFound
		}
		return nil, err
	}
	return &member, nil
}

func GetTeamMemberById(teamId int, memberId int) (*TeamMember, error) {
	if teamId <= 0 || memberId <= 0 {
		return nil, ErrTeamMemberNotFound
	}
	var member TeamMember
	if err := DB.First(&member, "id = ? and team_id = ?", memberId, teamId).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, ErrTeamMemberNotFound
		}
		return nil, err
	}
	return &member, nil
}

// ListTeamMembers returns joined members ordered by role then join time.
func ListTeamMembers(teamId int) ([]*TeamMember, error) {
	var members []*TeamMember
	err := DB.Where("team_id = ?", teamId).
		Order("CASE role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END, id").
		Find(&members).Error
	return members, err
}

func CountTeamMembersByStatus(teamId int) (map[string]int, error) {
	type row struct {
		Status string
		Count  int
	}
	var rows []row
	err := DB.Model(&TeamMember{}).
		Select("status, count(*) as count").
		Where("team_id = ?", teamId).
		Group("status").
		Find(&rows).Error
	if err != nil {
		return nil, err
	}
	counts := make(map[string]int, len(rows))
	for _, r := range rows {
		counts[r.Status] = r.Count
	}
	return counts, nil
}
