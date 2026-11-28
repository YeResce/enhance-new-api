package model

import (
	"errors"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
)

// Invitation flow operations (TEAM_SUBSCRIPTION_PLAN.md §4.3, §9.2).
// Direct invitations reserve a seat; link invitations never reserve one and
// stay pending until an administrator approves them.

// GetAvailableTeamSeatForUpdate locks the first available seat of the team.
func GetAvailableTeamSeatForUpdate(tx *gorm.DB, teamId int) (*TeamSeat, error) {
	if tx == nil {
		tx = DB
	}
	var seat TeamSeat
	err := lockForUpdate(tx).
		Where("team_id = ? AND status = ?", teamId, TeamSeatStatusAvailable).
		Order("seat_index, id").First(&seat).Error
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, common.NewMessage("Team has no available seat")
		}
		return nil, err
	}
	return &seat, nil
}

func inviteeHintFor(username string) string {
	if len(username) <= 2 {
		return username
	}
	return username[:1] + "***" + username[len(username)-1:]
}

// validateTeamInvitationGuard checks the shared preconditions of every
// invitation write: the team runs an active subscription (§4.3).
func validateTeamInvitationGuard(runtime *TeamRuntime) error {
	if runtime.Team.Status != TeamStatusActive {
		return common.NewMessage("Team is not active")
	}
	if runtime.Subscription == nil || runtime.Subscription.Status != TeamSubscriptionStatusActive {
		return common.NewMessage("Team subscription is not active")
	}
	return nil
}

func encodeCapabilities(capabilities []string) (string, error) {
	if len(capabilities) == 0 {
		return "", nil
	}
	data, err := common.Marshal(capabilities)
	if err != nil {
		return "", err
	}
	return string(data), nil
}

func encodeModelLimits(models []string) string {
	if len(models) == 0 {
		return ""
	}
	// TeamMember.ModelLimits mirrors Token.ModelLimits: comma separated.
	result := ""
	for i, m := range models {
		if i > 0 {
			result += ","
		}
		result += m
	}
	return result
}

// CreateTeamDirectInvitation invites one exact username/email and reserves an
// available seat. Lookup failures return one generic message to prevent
// account enumeration (§4.3).
func CreateTeamDirectInvitation(teamId int, inviterId int, invitee string, role string, capabilities []string, modelLimits []string) (*TeamInvitation, error) {
	runtime, err := GetTeamRuntimeById(teamId)
	if err != nil {
		return nil, err
	}
	if err := validateTeamInvitationGuard(runtime); err != nil {
		return nil, err
	}
	if role == "" {
		role = TeamRoleMember
	}
	if role != TeamRoleAdmin && role != TeamRoleMember {
		return nil, common.NewMessage("Invalid team role")
	}

	var inviteeUser *User
	var user User
	if err := DB.Where("username = ?", invitee).First(&user).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, common.NewMessage("Invitation could not be sent")
		}
		return nil, err
	}
	inviteeUser = &user
	if _, err := GetTeamMemberByUserId(inviteeUser.Id); err == nil {
		return nil, common.NewMessage("Invitation could not be sent")
	}

	capabilitiesJson, err := encodeCapabilities(capabilities)
	if err != nil {
		return nil, err
	}
	now := common.GetTimestamp()
	invitation := &TeamInvitation{
		TeamId:        teamId,
		Mode:          TeamInvitationModeUsername,
		InviterId:     inviterId,
		InviteeUserId: inviteeUser.Id,
		InviteeHint:   inviteeHintFor(inviteeUser.Username),
		Role:          role,
		Capabilities:  capabilitiesJson,
		ModelLimits:   encodeModelLimits(modelLimits),
		Status:        TeamInvitationStatusPending,
		ExpiresAt:     now + int64(TeamInvitationValidityDays)*24*3600,
	}
	err = DB.Transaction(func(tx *gorm.DB) error {
		seat, seatErr := GetAvailableTeamSeatForUpdate(tx, teamId)
		if seatErr != nil {
			return seatErr
		}
		_, hash, hashErr := GenerateTeamInvitationToken()
		if hashErr != nil {
			return hashErr
		}
		invitation.TokenHash = hash
		if err := tx.Create(invitation).Error; err != nil {
			return err
		}
		seat.Status = TeamSeatStatusInvited
		seat.InvitationId = invitation.Id
		if err := tx.Save(seat).Error; err != nil {
			return err
		}
		invitation.SeatId = seat.Id
		return tx.Model(invitation).Update("seat_id", seat.Id).Error
	})
	if err != nil {
		return nil, err
	}
	InsertTeamAuditLog(&TeamAuditLog{
		TeamId: teamId, ActorId: inviterId, Action: "invitation.create",
		TargetType: "invitation", TargetId: invitation.Id,
		Detail: "mode=" + invitation.Mode,
	})
	return invitation, nil
}

// CreateTeamLinkInvitation mints a single-use join link valid for 7 days; it
// reserves no seat (§4.3). The raw token is returned once and never stored.
func CreateTeamLinkInvitation(teamId int, inviterId int, role string, capabilities []string, modelLimits []string) (*TeamInvitation, string, error) {
	runtime, err := GetTeamRuntimeById(teamId)
	if err != nil {
		return nil, "", err
	}
	if err := validateTeamInvitationGuard(runtime); err != nil {
		return nil, "", err
	}
	if role == "" {
		role = TeamRoleMember
	}
	if role != TeamRoleAdmin && role != TeamRoleMember {
		return nil, "", common.NewMessage("Invalid team role")
	}
	capabilitiesJson, err := encodeCapabilities(capabilities)
	if err != nil {
		return nil, "", err
	}
	raw, hash, err := GenerateTeamInvitationToken()
	if err != nil {
		return nil, "", err
	}
	now := common.GetTimestamp()
	invitation := &TeamInvitation{
		TeamId:       teamId,
		Mode:         TeamInvitationModeLink,
		InviterId:    inviterId,
		InviteeHint:  "",
		TokenHash:    hash,
		Role:         role,
		Capabilities: capabilitiesJson,
		ModelLimits:  encodeModelLimits(modelLimits),
		Status:       TeamInvitationStatusPending,
		ExpiresAt:    now + int64(TeamInvitationValidityDays)*24*3600,
	}
	if err := DB.Create(invitation).Error; err != nil {
		return nil, "", err
	}
	InsertTeamAuditLog(&TeamAuditLog{
		TeamId: teamId, ActorId: inviterId, Action: "invitation.create_link",
		TargetType: "invitation", TargetId: invitation.Id,
	})
	return invitation, raw, nil
}

// ResendTeamInvitation rotates the token and extends the expiry of a pending
// invitation (§9.2).
func ResendTeamInvitation(teamId int, invitationId int, operatorId int) (*TeamInvitation, string, error) {
	invitation, err := GetTeamInvitationById(teamId, invitationId)
	if err != nil {
		return nil, "", err
	}
	if invitation.Status != TeamInvitationStatusPending {
		return nil, "", common.NewMessage("Only pending invitations can be resent")
	}
	raw, hash, err := GenerateTeamInvitationToken()
	if err != nil {
		return nil, "", err
	}
	now := common.GetTimestamp()
	invitation.TokenHash = hash
	invitation.ExpiresAt = now + int64(TeamInvitationValidityDays)*24*3600
	if err := DB.Model(invitation).Select("token_hash", "expires_at", "responded_at").Updates(invitation).Error; err != nil {
		return nil, "", err
	}
	InsertTeamAuditLog(&TeamAuditLog{
		TeamId: teamId, ActorId: operatorId, Action: "invitation.resend",
		TargetType: "invitation", TargetId: invitation.Id,
	})
	return invitation, raw, nil
}

// RevokeTeamInvitation cancels a pending invitation and releases a reserved
// seat (§4.3).
func RevokeTeamInvitation(teamId int, invitationId int, operatorId int) error {
	invitation, err := GetTeamInvitationById(teamId, invitationId)
	if err != nil {
		return err
	}
	if invitation.Status != TeamInvitationStatusPending {
		return common.NewMessage("Only pending invitations can be revoked")
	}
	err = DB.Transaction(func(tx *gorm.DB) error {
		if invitation.SeatId > 0 {
			seat, seatErr := GetTeamSeatForUpdate(tx, teamId, invitation.SeatId)
			if seatErr == nil && seat.Status == TeamSeatStatusInvited && seat.InvitationId == invitation.Id {
				seat.Status = TeamSeatStatusAvailable
				seat.InvitationId = 0
				if err := tx.Save(seat).Error; err != nil {
					return err
				}
			}
		}
		if err := tx.Model(invitation).
			Updates(map[string]any{"status": TeamInvitationStatusRevoked, "responded_at": common.GetTimestamp()}).Error; err != nil {
			return err
		}
		return InsertTeamAuditLogTx(tx, &TeamAuditLog{
			TeamId: teamId, ActorId: operatorId, Action: "invitation.revoke",
			TargetType: "invitation", TargetId: invitation.Id,
		})
	})
	return err
}

// DeclineTeamInvitation lets the invitee decline a direct invitation; the
// reserved seat returns to available (§4.3).
func DeclineTeamInvitation(userId int, invitationId int) error {
	var invitation TeamInvitation
	if err := DB.First(&invitation, "id = ?", invitationId).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return ErrTeamInvitationNotFound
		}
		return err
	}
	if invitation.InviteeUserId != userId {
		return ErrTeamInvitationNotFound
	}
	if invitation.Status != TeamInvitationStatusPending {
		return common.NewMessage("Team invitation is no longer pending")
	}
	return DB.Transaction(func(tx *gorm.DB) error {
		if invitation.SeatId > 0 {
			seat, seatErr := GetTeamSeatForUpdate(tx, invitation.TeamId, invitation.SeatId)
			if seatErr == nil && seat.Status == TeamSeatStatusInvited && seat.InvitationId == invitation.Id {
				seat.Status = TeamSeatStatusAvailable
				seat.InvitationId = 0
				if err := tx.Save(seat).Error; err != nil {
					return err
				}
			}
		}
		return tx.Model(&invitation).
			Updates(map[string]any{"status": TeamInvitationStatusDeclined, "responded_at": common.GetTimestamp()}).Error
	})
}

// ApplyTeamJoinLink records a join application through a link token; the
// application stays pending until approved (§4.3).
func ApplyTeamJoinLink(userId int, username string, rawToken string) (*TeamInvitation, error) {
	invitation, err := GetTeamInvitationByTokenHash(HashTeamInvitationToken(rawToken))
	if err != nil {
		return nil, common.NewMessage("Team invitation link is invalid")
	}
	if invitation.Mode != TeamInvitationModeLink {
		return nil, common.NewMessage("Team invitation link is invalid")
	}
	now := common.GetTimestamp()
	if invitation.Status != TeamInvitationStatusPending {
		return nil, common.NewMessage("Team invitation link is no longer available")
	}
	if invitation.IsExpired(now) {
		return nil, common.NewMessage("Team invitation link has expired")
	}
	if _, err := GetTeamMemberByUserId(userId); err == nil {
		return nil, common.NewMessage("You already belong to a team")
	}
	if invitation.InviteeUserId != 0 && invitation.InviteeUserId != userId {
		return nil, common.NewMessage("This invitation already has a pending application")
	}
	runtime, err := GetTeamRuntimeById(invitation.TeamId)
	if err != nil {
		return nil, err
	}
	if err := validateTeamInvitationGuard(runtime); err != nil {
		return nil, err
	}
	if err := DB.Model(invitation).
		Updates(map[string]any{"invitee_user_id": userId, "invitee_hint": inviteeHintFor(username)}).Error; err != nil {
		return nil, err
	}
	invitation.InviteeUserId = userId
	invitation.InviteeHint = inviteeHintFor(username)
	return invitation, nil
}

// ApproveTeamJoinRequest activates the applicant when a seat is provided or
// the caller forces activation; otherwise the member lands in
// pending_activation until seats are purchased (§4.3).
func ApproveTeamJoinRequest(teamId int, invitationId int, seatId int, operatorId int) error {
	invitation, err := GetTeamInvitationById(teamId, invitationId)
	if err != nil {
		return err
	}
	if invitation.Mode != TeamInvitationModeLink || invitation.Status != TeamInvitationStatusPending {
		return common.NewMessage("Join request is not pending")
	}
	if invitation.InviteeUserId <= 0 {
		return common.NewMessage("Join request has no applicant")
	}
	now := common.GetTimestamp()
	runtime, err := GetTeamRuntimeById(teamId)
	if err != nil {
		return err
	}
	if err := validateTeamInvitationGuard(runtime); err != nil {
		return err
	}
	// Pre-check outside the transaction: reading the global DB inside an open
	// transaction starves the single-connection test database; the member
	// unique index still guards the race.
	if _, err := GetTeamMemberByUserId(invitation.InviteeUserId); err == nil {
		return common.NewMessage("The applicant already belongs to a team")
	}
	err = DB.Transaction(func(tx *gorm.DB) error {
		member := &TeamMember{
			TeamId:       teamId,
			UserId:       invitation.InviteeUserId,
			Role:         invitation.Role,
			Status:       TeamMemberStatusPendingActivation,
			Capabilities: invitation.Capabilities,
			ModelLimits:  invitation.ModelLimits,
			JoinedAt:     now,
		}
		if err := tx.Create(member).Error; err != nil {
			if isDuplicateKeyError(err) {
				return common.NewMessage("The applicant already belongs to a team")
			}
			return err
		}
		if seatId > 0 {
			seat, seatErr := GetTeamSeatForUpdate(tx, teamId, seatId)
			if seatErr != nil {
				return seatErr
			}
			if seat.Status != TeamSeatStatusAvailable {
				return common.NewMessage("Team seat is unavailable")
			}
			if err := activateSeatForMemberTx(tx, runtime, member, seat, now); err != nil {
				return err
			}
		}
		if err := tx.Model(invitation).
			Updates(map[string]any{"status": TeamInvitationStatusApproved, "responded_at": now}).Error; err != nil {
			return err
		}
		return InsertTeamAuditLogTx(tx, &TeamAuditLog{
			TeamId: teamId, ActorId: operatorId, Action: "join_request.approve",
			TargetType: "member", TargetId: member.Id,
		})
	})
	if err != nil {
		return err
	}
	InvalidateTeamRuntimeCache(invitation.InviteeUserId)
	return nil
}

// RejectTeamJoinRequest closes a pending link application (§4.3).
func RejectTeamJoinRequest(teamId int, invitationId int, operatorId int) error {
	invitation, err := GetTeamInvitationById(teamId, invitationId)
	if err != nil {
		return err
	}
	if invitation.Mode != TeamInvitationModeLink || invitation.Status != TeamInvitationStatusPending {
		return common.NewMessage("Join request is not pending")
	}
	err = DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Model(invitation).
			Updates(map[string]any{"status": TeamInvitationStatusDeclined, "responded_at": common.GetTimestamp()}).Error; err != nil {
			return err
		}
		return InsertTeamAuditLogTx(tx, &TeamAuditLog{
			TeamId: teamId, ActorId: operatorId, Action: "join_request.reject",
			TargetType: "invitation", TargetId: invitation.Id,
		})
	})
	return err
}

// AcceptTeamInvitation activates the invitee immediately with the reserved
// seat and the prorated first grant (§4.3).
func AcceptTeamInvitation(userId int, invitationId int) error {
	var invitation TeamInvitation
	if err := DB.First(&invitation, "id = ?", invitationId).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return ErrTeamInvitationNotFound
		}
		return err
	}
	if invitation.Mode == TeamInvitationModeLink {
		return common.NewMessage("Use the join request flow for link invitations")
	}
	if invitation.InviteeUserId != userId {
		return ErrTeamInvitationNotFound
	}
	now := common.GetTimestamp()
	if invitation.Status != TeamInvitationStatusPending {
		return common.NewMessage("Team invitation is no longer pending")
	}
	if invitation.IsExpired(now) {
		return common.NewMessage("Team invitation has expired")
	}
	if _, err := GetTeamMemberByUserId(userId); err == nil {
		return common.NewMessage("You already belong to a team")
	}
	runtime, err := GetTeamRuntimeById(invitation.TeamId)
	if err != nil {
		return err
	}
	if err := validateTeamInvitationGuard(runtime); err != nil {
		return err
	}
	err = DB.Transaction(func(tx *gorm.DB) error {
		if invitation.SeatId <= 0 {
			return common.NewMessage("Team seat is unavailable")
		}
		seat, err := GetTeamSeatForUpdate(tx, invitation.TeamId, invitation.SeatId)
		if err != nil {
			return err
		}
		if seat.Status != TeamSeatStatusInvited || seat.InvitationId != invitation.Id {
			return common.NewMessage("Team seat is unavailable")
		}
		member := &TeamMember{
			TeamId:       invitation.TeamId,
			UserId:       userId,
			Role:         invitation.Role,
			Status:       TeamMemberStatusPendingActivation,
			Capabilities: invitation.Capabilities,
			ModelLimits:  invitation.ModelLimits,
			JoinedAt:     now,
		}
		if err := tx.Create(member).Error; err != nil {
			if isDuplicateKeyError(err) {
				return common.NewMessage("You already belong to a team")
			}
			return err
		}
		if err := activateSeatForMemberTx(tx, runtime, member, seat, now); err != nil {
			return err
		}
		if err := tx.Model(invitation).
			Updates(map[string]any{"status": TeamInvitationStatusApplied, "responded_at": now}).Error; err != nil {
			return err
		}
		return InsertTeamAuditLogTx(tx, &TeamAuditLog{
			TeamId: invitation.TeamId, ActorId: userId, Action: "invitation.accept",
			TargetType: "member", TargetId: member.Id,
		})
	})
	if err != nil {
		return err
	}
	InvalidateTeamRuntimeCache(userId)
	return nil
}

// ListSelfTeamInvitations returns the pending invitations addressed to the
// user so the invitee can discover and accept them.
func ListSelfTeamInvitations(userId int) ([]*TeamInvitation, error) {
	var invitations []*TeamInvitation
	err := DB.Where("invitee_user_id = ? AND status = ?", userId, TeamInvitationStatusPending).
		Order("id desc").Find(&invitations).Error
	return invitations, err
}

// maskInvitationForSelf hides audit-only fields from the invitee view.
func (i *TeamInvitation) MaskForSelf() *TeamInvitation {
	masked := *i
	masked.TokenHash = ""
	return &masked
}
