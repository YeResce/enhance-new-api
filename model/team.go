package model

import (
	"errors"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
)

// Team lifecycle status (TEAM_SUBSCRIPTION_PLAN.md §4.1)
const (
	TeamStatusActive    = "active"
	TeamStatusGrace     = "grace"
	TeamStatusFrozen    = "frozen"
	TeamStatusDissolved = "dissolved"
)

// Member roles and capabilities (§3)
const (
	TeamRoleOwner  = "owner"
	TeamRoleAdmin  = "admin"
	TeamRoleMember = "member"

	TeamCapabilityManageMembers = "manage_members"
	TeamCapabilityManageBilling = "manage_billing"
	TeamCapabilityManageKeys    = "manage_keys"
	TeamCapabilityViewUsage     = "view_usage"
	TeamCapabilityManageModels  = "manage_models"
)

// Member status (§4.2). Members that did not join yet are rows in
// team_invitations, so team_members only stores joined states plus suspended.
const (
	TeamMemberStatusPendingActivation = "pending_activation"
	TeamMemberStatusActive            = "active"
	TeamMemberStatusSuspended         = "suspended"
)

var (
	ErrTeamNotFound         = errors.New("team not found")
	ErrTeamAlreadyExists    = errors.New("team already exists")
	ErrTeamMemberNotFound   = errors.New("team member not found")
	ErrTeamOwnerCannotLeave = errors.New("team owner cannot leave the team")
)

// Team is an independent billing subject with its own quota account, keys,
// seats and usage, isolated from personal wallet and personal subscription.
type Team struct {
	Id   int    `json:"id"`
	Name string `json:"name" gorm:"type:varchar(128);not null"`

	// One account owns at most one team.
	OwnerId int `json:"owner_id" gorm:"uniqueIndex"`

	Status string `json:"status" gorm:"type:varchar(16);not null;default:'active'"`

	CreatedAt int64 `json:"created_at" gorm:"bigint"`
	UpdatedAt int64 `json:"updated_at" gorm:"bigint"`
}

func (t *Team) BeforeCreate(tx *gorm.DB) error {
	if t.Status == "" {
		t.Status = TeamStatusActive
	}
	now := common.GetTimestamp()
	t.CreatedAt = now
	t.UpdatedAt = now
	return nil
}

func (t *Team) BeforeUpdate(tx *gorm.DB) error {
	t.UpdatedAt = common.GetTimestamp()
	return nil
}

func (t *Team) IsActive() bool {
	return t.Status == TeamStatusActive
}

func (t *Team) CanUseKeys() bool {
	// Team keys work only while the subscription is running (§4.1/§4.5).
	return t.Status == TeamStatusActive
}

func GetTeamById(id int) (*Team, error) {
	if id <= 0 {
		return nil, ErrTeamNotFound
	}
	var team Team
	if err := DB.First(&team, "id = ?", id).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, ErrTeamNotFound
		}
		return nil, err
	}
	return &team, nil
}

// GetTeamByOwnerId returns the team owned by the user; a user can own at most
// one team (unique owner_id).
func GetTeamByOwnerId(ownerId int) (*Team, error) {
	if ownerId <= 0 {
		return nil, ErrTeamNotFound
	}
	var team Team
	if err := DB.First(&team, "owner_id = ?", ownerId).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, ErrTeamNotFound
		}
		return nil, err
	}
	return &team, nil
}

func GetTeamByMember(userId int) (*Team, *TeamMember, error) {
	member, err := GetTeamMemberByUserId(userId)
	if err != nil {
		return nil, nil, err
	}
	team, err := GetTeamById(member.TeamId)
	if err != nil {
		return nil, nil, err
	}
	return team, member, nil
}

func InsertTeam(team *Team) error {
	if len(team.Name) < 2 || len(team.Name) > 40 {
		return common.NewMessage("Team name must be 2-40 characters")
	}
	if err := DB.Create(team).Error; err != nil {
		if isDuplicateKeyError(err) {
			return ErrTeamAlreadyExists
		}
		return err
	}
	return nil
}

// isDuplicateKeyError reports unique-constraint violations from the SQLite,
// MySQL and PostgreSQL drivers so callers can map them to stable business
// errors instead of leaking dialect messages.
func isDuplicateKeyError(err error) bool {
	if err == nil {
		return false
	}
	if errors.Is(err, gorm.ErrDuplicatedKey) {
		return true
	}
	msg := err.Error()
	return strings.Contains(msg, "UNIQUE constraint failed") ||
		strings.Contains(msg, "duplicate key value") ||
		strings.Contains(msg, "Duplicate entry")
}

func (t *Team) UpdateStatus(status string) error {
	t.Status = status
	return DB.Model(t).Select("status", "updated_at").Updates(t).Error
}

func (t *Team) Rename(name string) error {
	if len(name) < 2 || len(name) > 40 {
		return common.NewMessage("Team name must be 2-40 characters")
	}
	t.Name = name
	return DB.Model(t).Select("name", "updated_at").Updates(t).Error
}

// HasTeamCapability reports whether the member's stored capability list grants
// the capability. Owners always have every capability (§3.2).
func HasTeamCapability(role string, capabilitiesJson string, capability string) bool {
	if role == TeamRoleOwner {
		return true
	}
	if capability == "" {
		return false
	}
	var caps []string
	if capabilitiesJson != "" {
		if err := common.UnmarshalJsonStr(capabilitiesJson, &caps); err != nil {
			return false
		}
	}
	for _, c := range caps {
		if c == capability {
			return true
		}
	}
	return false
}

func (m *TeamMember) HasCapability(capability string) bool {
	return HasTeamCapability(m.Role, m.Capabilities, capability)
}
