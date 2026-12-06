package model

import (
	"errors"
	"strings"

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
	characters := []rune(username)
	if len(characters) <= 2 {
		return username
	}
	return string(characters[0]) + "***" + string(characters[len(characters)-1])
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

func validateTeamInvitationGrant(tx *gorm.DB, teamId int, inviterId int, role string, capabilities []string, modelLimits string) error {
	var inviter TeamMember
	err := lockForUpdate(tx).First(&inviter, "team_id = ? AND user_id = ?", teamId, inviterId).Error
	if err != nil && !errors.Is(err, gorm.ErrRecordNotFound) {
		return err
	}
	if err != nil || inviter.Status == TeamMemberStatusSuspended || !inviter.HasCapability(TeamCapabilityManageMembers) {
		return common.NewMessage("You do not have permission to perform this team action")
	}
	if role != TeamRoleMember && role != TeamRoleAdmin {
		return common.NewMessage("Invalid team role")
	}
	if role == TeamRoleAdmin && inviter.Role != TeamRoleOwner {
		return common.NewMessage("Only the team owner can change member roles")
	}
	for _, capability := range capabilities {
		if !inviter.HasCapability(capability) {
			return common.NewMessage("Cannot grant capabilities beyond your own")
		}
	}
	if modelLimits != "" && !inviter.HasCapability(TeamCapabilityManageModels) {
		return common.NewMessage("You do not have permission to perform this team action")
	}
	return nil
}

func (invitation *TeamInvitation) validateGrant(tx *gorm.DB, inviterId int) error {
	var capabilities []string
	if invitation.Capabilities != "" {
		if err := common.UnmarshalJsonStr(invitation.Capabilities, &capabilities); err != nil {
			return err
		}
	}
	return validateTeamInvitationGrant(tx, invitation.TeamId, inviterId, invitation.Role, capabilities, invitation.ModelLimits)
}

// CreateTeamDirectInvitation invites one exact username/email and reserves an
// available seat. Lookup failures return one generic message to prevent
// account enumeration (§4.3).
func CreateTeamDirectInvitation(teamId int, inviterId int, invitee string, role string, capabilities []string, modelLimits []string, mode ...string) (*TeamInvitation, error) {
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

	invitationMode := TeamInvitationModeUsername
	if len(mode) > 0 {
		invitationMode = mode[0]
	}
	invitee = strings.TrimSpace(invitee)
	var inviteeUser *User
	switch invitationMode {
	case TeamInvitationModeEmail:
		inviteeUser, err = GetUniqueUserByEmail(invitee)
	case TeamInvitationModeUsername:
		var user User
		err = DB.First(&user, "username = ?", invitee).Error
		if err == nil && user.Username != invitee {
			err = gorm.ErrRecordNotFound
		}
		inviteeUser = &user
	default:
		return nil, common.NewMessage("Invalid parameters")
	}
	if errors.Is(err, gorm.ErrRecordNotFound) || errors.Is(err, ErrEmailNotFound) || errors.Is(err, ErrEmailAmbiguous) {
		return nil, common.NewMessage("Invitation could not be sent")
	}
	if err != nil {
		return nil, err
	}
	if _, err := GetTeamMemberByUserId(inviteeUser.Id); !errors.Is(err, ErrTeamMemberNotFound) {
		if err != nil {
			return nil, err
		}
		return nil, common.NewMessage("Invitation could not be sent")
	}

	capabilitiesJson, err := encodeCapabilities(capabilities)
	if err != nil {
		return nil, err
	}
	now := common.GetTimestamp()
	invitation := &TeamInvitation{
		TeamId:        teamId,
		Mode:          invitationMode,
		InviterId:     inviterId,
		InviteeUserId: inviteeUser.Id,
		InviteeHint:   inviteeHintFor(inviteeUser.Username),
		Role:          role,
		Capabilities:  capabilitiesJson,
		ModelLimits:   strings.Join(modelLimits, ","),
		Status:        TeamInvitationStatusPending,
		ExpiresAt:     now + int64(TeamInvitationValidityDays)*24*3600,
	}
	err = DB.Transaction(func(tx *gorm.DB) error {
		if err := validateTeamInvitationGrant(tx, teamId, inviterId, role, capabilities, invitation.ModelLimits); err != nil {
			return err
		}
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
		ModelLimits:  strings.Join(modelLimits, ","),
		Status:       TeamInvitationStatusPending,
		ExpiresAt:    now + int64(TeamInvitationValidityDays)*24*3600,
	}
	if err := DB.Transaction(func(tx *gorm.DB) error {
		if err := validateTeamInvitationGrant(tx, teamId, inviterId, role, capabilities, invitation.ModelLimits); err != nil {
			return err
		}
		return tx.Create(invitation).Error
	}); err != nil {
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
	if invitation.Mode == TeamInvitationModeLink && invitation.InviteeUserId != 0 {
		return nil, "", common.NewMessage("Join request is already pending")
	}
	raw, hash, err := GenerateTeamInvitationToken()
	if err != nil {
		return nil, "", err
	}
	if invitation.Mode != TeamInvitationModeLink {
		raw = ""
	}
	now := common.GetTimestamp()
	err = DB.Transaction(func(tx *gorm.DB) error {
		if err := invitation.validateGrant(tx, invitation.InviterId); err != nil {
			return err
		}
		if operatorId != invitation.InviterId {
			if err := invitation.validateGrant(tx, operatorId); err != nil {
				return err
			}
		}
		update := tx.Model(invitation).
			Where("status = ? AND token_hash = ? AND invitee_user_id = ? AND expires_at > ?", TeamInvitationStatusPending, invitation.TokenHash, invitation.InviteeUserId, now).
			Updates(map[string]any{"token_hash": hash, "expires_at": now + int64(TeamInvitationValidityDays)*24*3600})
		if update.Error != nil {
			return update.Error
		}
		if update.RowsAffected != 1 {
			return common.NewMessage("Only pending invitations can be resent")
		}
		return nil
	})
	if err != nil {
		return nil, "", err
	}
	invitation.TokenHash = hash
	invitation.ExpiresAt = now + int64(TeamInvitationValidityDays)*24*3600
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
		if err := invitation.respond(tx, TeamInvitationStatusRevoked, common.GetTimestamp(), false); err != nil {
			return err
		}
		if err := invitation.releaseReservedSeat(tx); err != nil {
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
	if invitation.Mode == TeamInvitationModeLink || invitation.InviteeUserId != userId {
		return ErrTeamInvitationNotFound
	}
	if invitation.Status != TeamInvitationStatusPending {
		return common.NewMessage("Team invitation is no longer pending")
	}
	return DB.Transaction(func(tx *gorm.DB) error {
		if err := invitation.respond(tx, TeamInvitationStatusDeclined, common.GetTimestamp(), false); err != nil {
			return err
		}
		if err := invitation.releaseReservedSeat(tx); err != nil {
			return err
		}
		return nil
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
	if _, err := GetTeamMemberByUserId(userId); !errors.Is(err, ErrTeamMemberNotFound) {
		if err != nil {
			return nil, err
		}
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
	if invitation.InviteeUserId == userId {
		return invitation, nil
	}
	update := DB.Model(invitation).
		Where("token_hash = ? AND status = ? AND invitee_user_id = 0 AND expires_at > ?", invitation.TokenHash, TeamInvitationStatusPending, now).
		Updates(map[string]any{"invitee_user_id": userId, "invitee_hint": inviteeHintFor(username)})
	if update.Error != nil {
		return nil, update.Error
	}
	if update.RowsAffected != 1 {
		return nil, common.NewMessage("Team invitation link is no longer available")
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
	if invitation.IsExpired(now) {
		return common.NewMessage("Team invitation has expired")
	}
	runtime, err := GetTeamRuntimeById(teamId)
	if err != nil {
		return err
	}
	if err := validateTeamInvitationGuard(runtime); err != nil {
		return err
	}
	if _, err := GetTeamMemberByUserId(invitation.InviteeUserId); !errors.Is(err, ErrTeamMemberNotFound) {
		if err == nil {
			return common.NewMessage("The applicant already belongs to a team")
		}
		return err
	}
	err = DB.Transaction(func(tx *gorm.DB) error {
		if err := invitation.validateGrant(tx, invitation.InviterId); err != nil {
			return err
		}
		if operatorId != invitation.InviterId {
			if err := invitation.validateGrant(tx, operatorId); err != nil {
				return err
			}
		}
		if err := invitation.respond(tx, TeamInvitationStatusApproved, now, true); err != nil {
			return err
		}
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
	if invitation.Mode != TeamInvitationModeLink || invitation.Status != TeamInvitationStatusPending || invitation.InviteeUserId <= 0 {
		return common.NewMessage("Join request is not pending")
	}
	err = DB.Transaction(func(tx *gorm.DB) error {
		if err := invitation.respond(tx, TeamInvitationStatusDeclined, common.GetTimestamp(), false); err != nil {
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
	if invitation.Mode == TeamInvitationModeLink || invitation.InviteeUserId != userId {
		return ErrTeamInvitationNotFound
	}
	now := common.GetTimestamp()
	if invitation.Status != TeamInvitationStatusPending {
		return common.NewMessage("Team invitation is no longer pending")
	}
	if invitation.IsExpired(now) {
		return common.NewMessage("Team invitation has expired")
	}
	if _, err := GetTeamMemberByUserId(userId); !errors.Is(err, ErrTeamMemberNotFound) {
		if err == nil {
			return common.NewMessage("You already belong to a team")
		}
		return err
	}
	runtime, err := GetTeamRuntimeById(invitation.TeamId)
	if err != nil {
		return err
	}
	if err := validateTeamInvitationGuard(runtime); err != nil {
		return err
	}
	err = DB.Transaction(func(tx *gorm.DB) error {
		if err := invitation.validateGrant(tx, invitation.InviterId); err != nil {
			return err
		}
		if err := invitation.respond(tx, TeamInvitationStatusApplied, now, true); err != nil {
			return err
		}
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
	err := DB.Where("invitee_user_id = ? AND status = ? AND expires_at > ?", userId, TeamInvitationStatusPending, common.GetTimestamp()).
		Order("id desc").Find(&invitations).Error
	return invitations, err
}

func GetAcceptedTeamInvitationById(id int) (*TeamInvitation, error) {
	if id <= 0 {
		return nil, ErrTeamInvitationNotFound
	}
	var invitation TeamInvitation
	if err := DB.First(&invitation, "id = ? AND status = ?", id, TeamInvitationStatusApplied).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, ErrTeamInvitationNotFound
		}
		return nil, err
	}
	return &invitation, nil
}

// maskInvitationForSelf hides audit-only fields from the invitee view.
func (i *TeamInvitation) MaskForSelf() *TeamInvitation {
	masked := *i
	masked.TokenHash = ""
	return &masked
}

func (invitation *TeamInvitation) respond(tx *gorm.DB, status string, now int64, requireUnexpired bool) error {
	query := tx.Model(invitation).
		Where("status = ? AND invitee_user_id = ?", TeamInvitationStatusPending, invitation.InviteeUserId)
	if requireUnexpired {
		query = query.Where("expires_at > ?", now)
	}
	update := query.Updates(map[string]any{"status": status, "responded_at": now})
	if update.Error != nil {
		return update.Error
	}
	if update.RowsAffected != 1 {
		return common.NewMessage("Team invitation is no longer pending")
	}
	return nil
}
