package controller

import (
	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service"
	"github.com/gin-gonic/gin"
)

type CreateTeamInvitationRequest struct {
	Mode         string   `json:"mode"`
	Invitee      string   `json:"invitee"`
	Role         string   `json:"role"`
	Capabilities []string `json:"capabilities"`
	ModelLimits  []string `json:"model_limits"`
}

// maskTeamInvitationForAdmin hides the stored token hash from every view;
// only freshly minted raw tokens are returned once (§12).
func maskTeamInvitation(invitation *model.TeamInvitation) *model.TeamInvitation {
	masked := *invitation
	masked.TokenHash = ""
	return &masked
}

func ListTeamInvitations(c *gin.Context) {
	runtime, ok := requireTeamCapability(c, model.TeamCapabilityManageMembers)
	if !ok {
		return
	}
	pageInfo := common.GetPageQuery(c)
	invitations, total, err := model.ListTeamInvitations(runtime.Team.Id, pageInfo.GetStartIdx(), pageInfo.GetPageSize())
	if err != nil {
		common.ApiError(c, err)
		return
	}
	result := make([]*model.TeamInvitation, 0, len(invitations))
	for _, invitation := range invitations {
		result = append(result, maskTeamInvitation(invitation))
	}
	pageInfo.SetTotal(int(total))
	pageInfo.SetItems(result)
	common.ApiSuccess(c, pageInfo)
}

func CreateTeamInvitation(c *gin.Context) {
	runtime, ok := requireTeamCapability(c, model.TeamCapabilityManageMembers)
	if !ok {
		return
	}
	var req CreateTeamInvitationRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		common.ApiErrorT(c, "Invalid parameters")
		return
	}
	switch req.Mode {
	case model.TeamInvitationModeUsername, model.TeamInvitationModeEmail:
		if req.Invitee == "" {
			common.ApiErrorT(c, "Invalid parameters")
			return
		}
		invitation, err := model.CreateTeamDirectInvitation(
			runtime.Team.Id, runtime.Member.UserId, req.Invitee, req.Role, req.Capabilities, req.ModelLimits, req.Mode)
		if err != nil {
			common.ApiError(c, err)
			return
		}
		service.NotifyTeamInvitation(invitation.InviteeUserId, runtime.Team.Name)
		common.ApiSuccess(c, gin.H{"invitation": maskTeamInvitation(invitation)})
	case model.TeamInvitationModeLink:
		invitation, rawToken, err := model.CreateTeamLinkInvitation(
			runtime.Team.Id, runtime.Member.UserId, req.Role, req.Capabilities, req.ModelLimits)
		if err != nil {
			common.ApiError(c, err)
			return
		}
		common.ApiSuccess(c, gin.H{"invitation": maskTeamInvitation(invitation), "token": rawToken})
	default:
		common.ApiErrorT(c, "Invalid parameters")
	}
}

func RevokeTeamInvitation(c *gin.Context) {
	runtime, ok := requireTeamCapability(c, model.TeamCapabilityManageMembers)
	if !ok {
		return
	}
	invitationId, ok := parseTeamIdParam(c)
	if !ok {
		return
	}
	if err := model.RevokeTeamInvitation(runtime.Team.Id, invitationId, runtime.Member.UserId); err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, nil)
}

func ResendTeamInvitation(c *gin.Context) {
	runtime, ok := requireTeamCapability(c, model.TeamCapabilityManageMembers)
	if !ok {
		return
	}
	invitationId, ok := parseTeamIdParam(c)
	if !ok {
		return
	}
	invitation, rawToken, err := model.ResendTeamInvitation(runtime.Team.Id, invitationId, runtime.Member.UserId)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	if rawToken == "" {
		service.NotifyTeamInvitation(invitation.InviteeUserId, runtime.Team.Name)
	}
	common.ApiSuccess(c, gin.H{"invitation": maskTeamInvitation(invitation), "token": rawToken})
}

// ListSelfTeamInvitations lets the invitee discover pending invitations so
// they can accept or decline them from the console.
func ListSelfTeamInvitations(c *gin.Context) {
	userId := c.GetInt("id")
	invitations, err := model.ListSelfTeamInvitations(userId)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	type invitationView struct {
		*model.TeamInvitation
		TeamName string `json:"team_name"`
	}
	result := make([]invitationView, 0, len(invitations))
	for _, invitation := range invitations {
		team, err := model.GetTeamById(invitation.TeamId)
		if err != nil {
			common.ApiError(c, err)
			return
		}
		result = append(result, invitationView{maskTeamInvitation(invitation), team.Name})
	}
	common.ApiSuccess(c, result)
}

func AcceptTeamInvitation(c *gin.Context) {
	userId := c.GetInt("id")
	invitationId, ok := parseTeamIdParam(c)
	if !ok {
		return
	}
	if err := model.AcceptTeamInvitation(userId, invitationId); err != nil {
		common.ApiError(c, err)
		return
	}
	// 通知团队所有者（§11.1）：邀请接受后触发，失败不影响业务。
	if invitation, err := model.GetAcceptedTeamInvitationById(invitationId); err == nil {
		if team, err := model.GetTeamById(invitation.TeamId); err == nil {
			user, userErr := model.GetUserById(userId, false)
			if userErr == nil {
				service.NotifyTeamMemberJoined(team.OwnerId, user.Username, team.Name)
			}
		}
	}
	common.ApiSuccess(c, nil)
}

func DeclineTeamInvitation(c *gin.Context) {
	userId := c.GetInt("id")
	invitationId, ok := parseTeamIdParam(c)
	if !ok {
		return
	}
	if err := model.DeclineTeamInvitation(userId, invitationId); err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, nil)
}

func ApplyTeamJoinLink(c *gin.Context) {
	userId := c.GetInt("id")
	var req struct {
		Token string `json:"token"`
	}
	if err := c.ShouldBindJSON(&req); err != nil || req.Token == "" {
		common.ApiErrorT(c, "Invalid parameters")
		return
	}
	var user *model.User
	if caller, err := model.GetUserById(userId, false); err == nil {
		user = caller
	}
	if user == nil {
		common.ApiErrorT(c, "Invalid parameters")
		return
	}
	invitation, err := model.ApplyTeamJoinLink(userId, user.Username, req.Token)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, gin.H{"invitation": maskTeamInvitation(invitation)})
}

func ListTeamJoinRequests(c *gin.Context) {
	runtime, ok := requireTeamCapability(c, model.TeamCapabilityManageMembers)
	if !ok {
		return
	}
	pageInfo := common.GetPageQuery(c)
	requests, total, err := model.ListPendingJoinRequests(runtime.Team.Id, pageInfo.GetStartIdx(), pageInfo.GetPageSize())
	if err != nil {
		common.ApiError(c, err)
		return
	}
	result := make([]*model.TeamInvitation, 0, len(requests))
	for _, invitation := range requests {
		result = append(result, maskTeamInvitation(invitation))
	}
	pageInfo.SetTotal(int(total))
	pageInfo.SetItems(result)
	common.ApiSuccess(c, pageInfo)
}

// ApproveTeamJoinRequest approves a link application; with a seat the member
// activates immediately, without one they stay pending_activation (§4.3).
func ApproveTeamJoinRequest(c *gin.Context) {
	runtime, ok := requireTeamCapability(c, model.TeamCapabilityManageMembers)
	if !ok {
		return
	}
	invitationId, ok := parseTeamIdParam(c)
	if !ok {
		return
	}
	var req struct {
		SeatId int `json:"seat_id"`
	}
	_ = c.ShouldBindJSON(&req)

	seatId := req.SeatId
	if seatId <= 0 {
		seats, err := model.ListTeamSeats(runtime.Team.Id)
		if err != nil {
			common.ApiError(c, err)
			return
		}
		for _, seat := range seats {
			if seat.Status == model.TeamSeatStatusAvailable {
				seatId = seat.Id
				break
			}
		}
	}
	if err := model.ApproveTeamJoinRequest(runtime.Team.Id, invitationId, seatId, runtime.Member.UserId); err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, nil)
}

func RejectTeamJoinRequest(c *gin.Context) {
	runtime, ok := requireTeamCapability(c, model.TeamCapabilityManageMembers)
	if !ok {
		return
	}
	invitationId, ok := parseTeamIdParam(c)
	if !ok {
		return
	}
	if err := model.RejectTeamJoinRequest(runtime.Team.Id, invitationId, runtime.Member.UserId); err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, nil)
}

// AssignSeat assigns an available seat to a pending_activation member (§9.2
// POST /api/team/seats/:id/assign).
func AssignSeat(c *gin.Context) {
	runtime, ok := requireTeamCapability(c, model.TeamCapabilityManageMembers)
	if !ok {
		return
	}
	seatId, ok := parseTeamIdParam(c)
	if !ok {
		return
	}
	var req struct {
		MemberId int `json:"member_id"`
	}
	if err := c.ShouldBindJSON(&req); err != nil || req.MemberId <= 0 {
		common.ApiErrorT(c, "Invalid parameters")
		return
	}
	if err := model.AssignSeatToMember(runtime.Team.Id, req.MemberId, seatId, runtime.Member.UserId); err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, nil)
}
