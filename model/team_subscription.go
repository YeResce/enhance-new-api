package model

import (
	"errors"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
)

// Team subscription status (TEAM_SUBSCRIPTION_PLAN.md §4.5, §7.1).
const (
	TeamSubscriptionStatusActive    = "active"
	TeamSubscriptionStatusGrace     = "grace"
	TeamSubscriptionStatusExpired   = "expired"
	TeamSubscriptionStatusCancelled = "cancelled"
)

// TeamBenefitsSnapshot freezes all plan benefits at purchase/renewal time, so
// later plan edits only affect the next renewal (§6.4).
type TeamBenefitsSnapshot struct {
	PlanId            int                `json:"plan_id"`
	PlanTitle         string             `json:"plan_title"`
	PricePerSeat      float64            `json:"price_per_seat"`
	QuotaPerSeat      int64              `json:"quota_per_seat"`
	DurationMonths    int                `json:"duration_months"`
	SharedPoolEnabled bool               `json:"shared_pool_enabled"`
	GroupRatios       map[string]float64 `json:"group_ratios"`
	ModelRatios       map[string]float64 `json:"model_ratios"`
	AllowedModels     []string           `json:"allowed_models"`
	ReleaseThreshold  int64              `json:"release_threshold"`
	MaxKeysPerMember  int                `json:"max_keys_per_member"`
}

// TeamSubscription is the single running subscription of a team; the plan
// guarantees at most one active/grace row per team (§7.3, enforced with a
// team row lock, not partial indexes).
type TeamSubscription struct {
	Id     int `json:"id"`
	TeamId int `json:"team_id" gorm:"index"`
	PlanId int `json:"plan_id" gorm:"index"`

	Status    string `json:"status" gorm:"type:varchar(16);not null;default:'active'"`
	SeatCount int    `json:"seat_count" gorm:"type:int;not null;default:0"`

	StartTime int64 `json:"start_time" gorm:"bigint"`
	EndTime   int64 `json:"end_time" gorm:"bigint"`

	// Current billing cycle; monthly reset runs when cycle_end passes.
	CycleStart int64 `json:"cycle_start" gorm:"bigint"`
	CycleEnd   int64 `json:"cycle_end" gorm:"bigint"`

	BenefitsSnapshot string `json:"benefits_snapshot" gorm:"type:text"`

	// Idempotency marker: the cycle whose end already triggered a reset.
	LastResetCycleEnd int64 `json:"last_reset_cycle_end" gorm:"bigint"`

	CreatedAt int64 `json:"created_at" gorm:"bigint"`
	UpdatedAt int64 `json:"updated_at" gorm:"bigint"`
}

func (s *TeamSubscription) BeforeCreate(tx *gorm.DB) error {
	now := common.GetTimestamp()
	s.CreatedAt = now
	s.UpdatedAt = now
	return nil
}

func (s *TeamSubscription) BeforeUpdate(tx *gorm.DB) error {
	s.UpdatedAt = common.GetTimestamp()
	return nil
}

var ErrTeamSubscriptionNotFound = errors.New("team subscription not found")

func GetTeamSubscriptionById(id int) (*TeamSubscription, error) {
	if id <= 0 {
		return nil, ErrTeamSubscriptionNotFound
	}
	var sub TeamSubscription
	if err := DB.First(&sub, "id = ?", id).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, ErrTeamSubscriptionNotFound
		}
		return nil, err
	}
	return &sub, nil
}

// GetRunningTeamSubscriptionByTeamId returns the active/grace subscription of
// the team, if any.
func GetRunningTeamSubscriptionByTeamId(teamId int) (*TeamSubscription, error) {
	if teamId <= 0 {
		return nil, ErrTeamSubscriptionNotFound
	}
	var sub TeamSubscription
	err := DB.Where("team_id = ? AND status IN ?", teamId,
		[]string{TeamSubscriptionStatusActive, TeamSubscriptionStatusGrace}).
		Order("id desc").First(&sub).Error
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, ErrTeamSubscriptionNotFound
		}
		return nil, err
	}
	return &sub, nil
}

func ParseTeamBenefitsSnapshot(snapshotJson string) (*TeamBenefitsSnapshot, error) {
	if snapshotJson == "" {
		return nil, errors.New("team benefits snapshot is empty")
	}
	var snapshot TeamBenefitsSnapshot
	if err := common.UnmarshalJsonStr(snapshotJson, &snapshot); err != nil {
		return nil, err
	}
	return &snapshot, nil
}

// NewTeamBenefitsSnapshot builds the immutable benefit snapshot from a plan.
func NewTeamBenefitsSnapshot(plan *TeamPlan) (*TeamBenefitsSnapshot, error) {
	groupRatios, err := plan.GetGroupRatios()
	if err != nil {
		return nil, err
	}
	modelRatios, err := plan.GetModelRatios()
	if err != nil {
		return nil, err
	}
	allowedModels, err := plan.GetAllowedModels()
	if err != nil {
		return nil, err
	}
	plan.NormalizeDefaults()
	return &TeamBenefitsSnapshot{
		PlanId:            plan.Id,
		PlanTitle:         plan.Title,
		PricePerSeat:      plan.PricePerSeat,
		QuotaPerSeat:      plan.QuotaPerSeat,
		DurationMonths:    plan.DurationMonths,
		SharedPoolEnabled: plan.SharedPoolEnabled,
		GroupRatios:       groupRatios,
		ModelRatios:       modelRatios,
		AllowedModels:     allowedModels,
		ReleaseThreshold:  plan.ReleaseThreshold,
		MaxKeysPerMember:  plan.MaxKeysPerMember,
	}, nil
}

func (b *TeamBenefitsSnapshot) Marshal() (string, error) {
	data, err := common.Marshal(b)
	if err != nil {
		return "", err
	}
	return string(data), nil
}
