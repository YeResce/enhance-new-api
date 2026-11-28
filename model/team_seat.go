package model

import (
	"errors"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
)

// Seat status state machine (TEAM_SUBSCRIPTION_PLAN.md §4.4).
const (
	TeamSeatStatusAvailable = "available"
	TeamSeatStatusInvited   = "invited"
	TeamSeatStatusActive    = "active"
	TeamSeatStatusLocked    = "locked"
	TeamSeatStatusExpired   = "expired"
	TeamSeatStatusRefunded  = "refunded"
)

// Locked reasons (§4.6).
const (
	TeamSeatLockedReasonThreshold     = "threshold"
	TeamSeatLockedReasonPoolExhausted = "pool_exhausted"
)

var ErrTeamSeatNotFound = errors.New("team seat not found")

// TeamSeat is one purchased seat. MemberId is nullable and the unique index
// allows multiple NULLs on all three databases (§7.3: one seat per member).
type TeamSeat struct {
	Id             int `json:"id"`
	TeamId         int `json:"team_id" gorm:"index"`
	SubscriptionId int `json:"subscription_id" gorm:"index"`

	MemberId     *int `json:"member_id" gorm:"uniqueIndex"`
	InvitationId int  `json:"invitation_id" gorm:"default:0"`
	SeatIndex    int  `json:"seat_index" gorm:"type:int;not null;default:0"`

	Status string `json:"status" gorm:"type:varchar(16);not null;default:'available'"`

	// Quota granted for the current cycle (prorated on activation, full Q on
	// monthly reset). Used tracks consumption charged to this seat.
	CycleGranted int64 `json:"cycle_granted" gorm:"type:bigint;not null;default:0"`
	CycleUsed    int64 `json:"cycle_used" gorm:"type:bigint;not null;default:0"`

	// Administrator allocation between active seats (independent mode).
	AllocatedQuota int64 `json:"allocated_quota" gorm:"type:bigint;not null;default:0"`

	// Add-on pack balance held by this seat (independent mode only).
	AddonBalance int64 `json:"addon_balance" gorm:"type:bigint;not null;default:0"`

	StartTime int64 `json:"start_time" gorm:"bigint"`
	EndTime   int64 `json:"end_time" gorm:"bigint"`

	// Unit price actually paid for this seat's latest cycle and the payer —
	// the refund rules refund unactivated seats to the original payer (§4.7).
	PaidPrice float64 `json:"paid_price" gorm:"type:decimal(10,6);not null;default:0"`
	PayerId   int     `json:"payer_id" gorm:"default:0"`

	LockedReason string `json:"locked_reason" gorm:"type:varchar(32);default:''"`

	CreatedAt int64 `json:"created_at" gorm:"bigint"`
	UpdatedAt int64 `json:"updated_at" gorm:"bigint"`
}

func (s *TeamSeat) BeforeCreate(tx *gorm.DB) error {
	if s.Status == "" {
		s.Status = TeamSeatStatusAvailable
	}
	now := common.GetTimestamp()
	s.CreatedAt = now
	s.UpdatedAt = now
	return nil
}

func (s *TeamSeat) BeforeUpdate(tx *gorm.DB) error {
	s.UpdatedAt = common.GetTimestamp()
	return nil
}

func (s *TeamSeat) IsOccupied() bool {
	return s.Status == TeamSeatStatusInvited || s.Status == TeamSeatStatusActive
}

func (s *TeamSeat) IsAdjustable() bool {
	// Allocation adjustments only touch active, unlocked seats (§5.2).
	return s.Status == TeamSeatStatusActive
}

func GetTeamSeatById(teamId int, seatId int) (*TeamSeat, error) {
	if teamId <= 0 || seatId <= 0 {
		return nil, ErrTeamSeatNotFound
	}
	var seat TeamSeat
	if err := DB.First(&seat, "id = ? and team_id = ?", seatId, teamId).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, ErrTeamSeatNotFound
		}
		return nil, err
	}
	return &seat, nil
}

func GetTeamSeatByMember(teamId int, memberId int) (*TeamSeat, error) {
	if teamId <= 0 || memberId <= 0 {
		return nil, ErrTeamSeatNotFound
	}
	var seat TeamSeat
	if err := DB.First(&seat, "team_id = ? and member_id = ?", teamId, memberId).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, ErrTeamSeatNotFound
		}
		return nil, err
	}
	return &seat, nil
}

func ListTeamSeats(teamId int) ([]*TeamSeat, error) {
	var seats []*TeamSeat
	err := DB.Where("team_id = ?", teamId).Order("seat_index, id").Find(&seats).Error
	return seats, err
}

// CountTeamSeatsByStatus returns seat counts grouped by status for the
// workbench seat card (§10.2).
func CountTeamSeatsByStatus(teamId int) (map[string]int, error) {
	type row struct {
		Status string
		Count  int
	}
	var rows []row
	err := DB.Model(&TeamSeat{}).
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

// GetTeamSeatForUpdate locks the seat row inside a transaction (§11.3).
func GetTeamSeatForUpdate(tx *gorm.DB, teamId int, seatId int) (*TeamSeat, error) {
	if tx == nil {
		tx = DB
	}
	var seat TeamSeat
	if err := lockForUpdate(tx).First(&seat, "id = ? and team_id = ?", seatId, teamId).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, ErrTeamSeatNotFound
		}
		return nil, err
	}
	return &seat, nil
}
