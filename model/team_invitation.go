package model

import (
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"errors"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
)

// Invitation modes (§4.3).
const (
	TeamInvitationModeUsername = "username"
	TeamInvitationModeEmail    = "email"
	TeamInvitationModeLink     = "link"
)

// Invitation status. Direct invitations (username/email) go pending ->
// applied; link applications go pending -> approved/declined.
const (
	TeamInvitationStatusPending  = "pending"
	TeamInvitationStatusApplied  = "applied"
	TeamInvitationStatusApproved = "approved"
	TeamInvitationStatusDeclined = "declined"
	TeamInvitationStatusRevoked  = "revoked"
	TeamInvitationStatusExpired  = "expired"
)

// Link invitations expire after 7 days and are single use (§4.3, §12).
const TeamInvitationValidityDays = 7

var ErrTeamInvitationNotFound = errors.New("team invitation not found")

// TeamInvitation reserves a seat (direct invitations only) and carries the
// role/capabilities/model scope applied on acceptance.
type TeamInvitation struct {
	Id     int `json:"id"`
	TeamId int `json:"team_id" gorm:"index"`

	Mode string `json:"mode" gorm:"type:varchar(16);not null"`
	// Operator who created the invitation.
	InviterId int `json:"inviter_id" gorm:"index"`

	// Target user for direct invitations; 0 for link invitations.
	InviteeUserId int    `json:"invitee_user_id" gorm:"default:0"`
	InviteeHint   string `json:"invitee_hint" gorm:"type:varchar(128);default:''"`

	// SHA-256 hex of the raw token; the raw value is never stored (§12).
	TokenHash string `json:"-" gorm:"type:varchar(64);uniqueIndex"`

	// Seat reserved by a direct invitation; 0 for link invitations.
	SeatId int `json:"seat_id" gorm:"default:0"`

	Role         string `json:"role" gorm:"type:varchar(16);default:'member'"`
	Capabilities string `json:"capabilities" gorm:"type:text"`
	ModelLimits  string `json:"model_limits" gorm:"type:text"`

	Status string `json:"status" gorm:"type:varchar(16);not null;default:'pending'"`

	ExpiresAt   int64 `json:"expires_at" gorm:"bigint"`
	CreatedAt   int64 `json:"created_at" gorm:"bigint"`
	RespondedAt int64 `json:"responded_at" gorm:"bigint"`
}

func (i *TeamInvitation) BeforeCreate(tx *gorm.DB) error {
	now := common.GetTimestamp()
	i.CreatedAt = now
	if i.ExpiresAt == 0 {
		i.ExpiresAt = now + int64(TeamInvitationValidityDays)*24*3600
	}
	return nil
}

func (i *TeamInvitation) IsExpired(now int64) bool {
	return i.ExpiresAt > 0 && i.ExpiresAt <= now
}

// GenerateTeamInvitationToken creates a 32-byte random token and returns the
// raw value (shown once to the administrator) plus its stored hash.
func GenerateTeamInvitationToken() (raw string, hash string, err error) {
	buf := make([]byte, 32)
	if _, err = rand.Read(buf); err != nil {
		return "", "", err
	}
	raw = hex.EncodeToString(buf)
	sum := sha256.Sum256([]byte(raw))
	hash = hex.EncodeToString(sum[:])
	return raw, hash, nil
}

// HashTeamInvitationToken hashes a raw token for constant-time comparison.
func HashTeamInvitationToken(raw string) string {
	sum := sha256.Sum256([]byte(raw))
	return hex.EncodeToString(sum[:])
}

// VerifyTeamInvitationToken compares a raw token against the stored hash in
// constant time.
func VerifyTeamInvitationToken(raw string, storedHash string) bool {
	if raw == "" || storedHash == "" {
		return false
	}
	computed := HashTeamInvitationToken(raw)
	return subtle.ConstantTimeCompare([]byte(computed), []byte(storedHash)) == 1
}

func GetTeamInvitationById(teamId int, id int) (*TeamInvitation, error) {
	if teamId <= 0 || id <= 0 {
		return nil, ErrTeamInvitationNotFound
	}
	var invitation TeamInvitation
	if err := DB.First(&invitation, "id = ? and team_id = ?", id, teamId).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, ErrTeamInvitationNotFound
		}
		return nil, err
	}
	return &invitation, nil
}

// GetTeamInvitationByTokenHash looks up an invitation independently of its status.
func GetTeamInvitationByTokenHash(hash string) (*TeamInvitation, error) {
	if hash == "" {
		return nil, ErrTeamInvitationNotFound
	}
	var invitation TeamInvitation
	if err := DB.First(&invitation, "token_hash = ?", hash).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, ErrTeamInvitationNotFound
		}
		return nil, err
	}
	return &invitation, nil
}

func ListTeamInvitations(teamId int, startIdx int, num int) ([]*TeamInvitation, int64, error) {
	var invitations []*TeamInvitation
	var total int64
	if err := DB.Model(&TeamInvitation{}).Where("team_id = ?", teamId).Count(&total).Error; err != nil {
		return nil, 0, err
	}
	err := DB.Where("team_id = ?", teamId).Order("id desc").Limit(num).Offset(startIdx).Find(&invitations).Error
	return invitations, total, err
}

// ListPendingJoinRequests returns open link invitations awaiting approval.
func ListPendingJoinRequests(teamId int, startIdx int, num int) ([]*TeamInvitation, int64, error) {
	var invitations []*TeamInvitation
	var total int64
	query := DB.Model(&TeamInvitation{}).
		Where("team_id = ? AND mode = ? AND status = ? AND invitee_user_id > 0 AND expires_at > ?",
			teamId, TeamInvitationModeLink, TeamInvitationStatusPending, common.GetTimestamp())
	if err := query.Count(&total).Error; err != nil {
		return nil, 0, err
	}
	err := query.Order("id desc").Limit(num).Offset(startIdx).Find(&invitations).Error
	return invitations, total, err
}

// ExpireTeamInvitations marks stale pending invitations as expired and
// releases the seats they reserved (§4.3: 过期后席位回到 available).
func ExpireTeamInvitations(limit int) (int, error) {
	if limit <= 0 {
		limit = 300
	}
	now := common.GetTimestamp()
	var invitations []TeamInvitation
	if err := DB.Where("status = ? AND expires_at > 0 AND expires_at <= ?", TeamInvitationStatusPending, now).
		Order("id").Limit(limit).Find(&invitations).Error; err != nil {
		return 0, err
	}
	expired := 0
	for i := range invitations {
		invitation := &invitations[i]
		var didExpire bool
		err := DB.Transaction(func(tx *gorm.DB) error {
			update := tx.Model(invitation).
				Where("status = ? AND expires_at > 0 AND expires_at <= ?", TeamInvitationStatusPending, now).
				Updates(map[string]any{"status": TeamInvitationStatusExpired, "responded_at": now})
			if update.Error != nil || update.RowsAffected == 0 {
				return update.Error
			}
			didExpire = true
			return invitation.releaseReservedSeat(tx)
		})
		if err != nil {
			return expired, err
		}
		if didExpire {
			expired++
		}
	}

	// Repair reservations left behind when older versions expired an
	// invitation and released its seat in separate transactions.
	closed := DB.Model(&TeamInvitation{}).Select("id").
		Where("status IN ?", []string{TeamInvitationStatusExpired, TeamInvitationStatusRevoked, TeamInvitationStatusDeclined})
	var seats []TeamSeat
	if err := DB.Where("status = ? AND invitation_id IN (?)", TeamSeatStatusInvited, closed).
		Order("id").Limit(limit).Find(&seats).Error; err != nil {
		return expired, err
	}
	for _, seat := range seats {
		invitation := TeamInvitation{Id: seat.InvitationId, TeamId: seat.TeamId, SeatId: seat.Id}
		if err := invitation.releaseReservedSeat(DB); err != nil {
			return expired, err
		}
	}
	return expired, nil
}

func (invitation *TeamInvitation) releaseReservedSeat(tx *gorm.DB) error {
	if invitation.SeatId <= 0 {
		return nil
	}
	return tx.Model(&TeamSeat{}).
		Where("id = ? AND team_id = ? AND status = ? AND invitation_id = ?",
			invitation.SeatId, invitation.TeamId, TeamSeatStatusInvited, invitation.Id).
		Updates(map[string]any{"status": TeamSeatStatusAvailable, "invitation_id": 0}).Error
}
