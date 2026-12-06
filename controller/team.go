package controller

import (
	"errors"
	"maps"
	"slices"
	"strconv"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/setting"
	"github.com/gin-gonic/gin"
)

// Team member DTO — whitelist only (§4.10): no email, personal balance,
// personal subscription, personal keys or registration data.
type TeamMemberDTO struct {
	Id           int      `json:"id"`
	UserId       int      `json:"user_id"`
	Username     string   `json:"username"`
	DisplayName  string   `json:"display_name"`
	Role         string   `json:"role"`
	Status       string   `json:"status"`
	Capabilities []string `json:"capabilities"`
	ModelLimits  string   `json:"model_limits"`
	BaseLimit    *int64   `json:"base_limit,omitempty"`

	CycleBaseUsed       *int64 `json:"cycle_base_used,omitempty"`
	CycleAddonUsed      *int64 `json:"cycle_addon_used,omitempty"`
	CycleStandardTokens *int64 `json:"cycle_standard_tokens,omitempty"`
	CycleRequests       *int   `json:"cycle_requests,omitempty"`

	SeatId     int    `json:"seat_id"`
	SeatStatus string `json:"seat_status"`

	JoinedAt    int64 `json:"joined_at"`
	ActivatedAt int64 `json:"activated_at"`
}

type CreateTeamRequest struct {
	Name string `json:"name"`
}

type UpdateTeamRequest struct {
	Name string `json:"name"`
}

type UpdateTeamMemberRequest struct {
	Role         *string  `json:"role"`
	Capabilities []string `json:"capabilities"`
	ModelLimits  []string `json:"model_limits"`
	BaseLimit    *int64   `json:"base_limit"`
}

func parseTeamIdParam(c *gin.Context) (int, bool) {
	id, err := strconv.Atoi(c.Param("id"))
	if err != nil || id <= 0 {
		common.ApiErrorT(c, "Invalid parameters")
		return 0, false
	}
	return id, true
}

// requireTeamCapability loads the caller's team membership and checks the
// capability. Platform administrators gain nothing here (§3.2, §3.3).
func requireTeamCapability(c *gin.Context, capability string) (*model.TeamRuntime, bool) {
	userId := c.GetInt("id")
	runtime, err := model.GetTeamRuntime(userId)
	if err != nil {
		common.ApiErrorT(c, "You are not a member of any team")
		return nil, false
	}
	if capability != "" && !runtime.Member.HasCapability(capability) {
		common.ApiErrorT(c, "You do not have permission to perform this team action")
		return nil, false
	}
	return runtime, true
}

func teamCapabilitiesList(member *model.TeamMember) []string {
	if member.Role == model.TeamRoleOwner {
		return []string{
			model.TeamCapabilityManageMembers,
			model.TeamCapabilityManageBilling,
			model.TeamCapabilityManageKeys,
			model.TeamCapabilityViewUsage,
			model.TeamCapabilityManageModels,
		}
	}
	caps := []string{}
	if member.Capabilities != "" {
		_ = common.UnmarshalJsonStr(member.Capabilities, &caps)
	}
	return caps
}

func buildTeamMemberDTO(member *model.TeamMember, seat *model.TeamSeat, viewer *model.TeamMember) *TeamMemberDTO {
	dto := &TeamMemberDTO{
		Id:          member.Id,
		UserId:      member.UserId,
		Role:        member.Role,
		Status:      member.Status,
		ModelLimits: member.ModelLimits,
		JoinedAt:    member.JoinedAt,
		ActivatedAt: member.ActivatedAt,
	}
	if viewer != nil {
		canViewUsage := viewer.Id == member.Id || viewer.HasCapability(model.TeamCapabilityViewUsage)
		if canViewUsage {
			dto.CycleBaseUsed = &member.CycleBaseUsed
			dto.CycleAddonUsed = &member.CycleAddonUsed
			dto.CycleStandardTokens = &member.CycleStandardTokens
			dto.CycleRequests = &member.CycleRequests
		}
		if canViewUsage || viewer.HasCapability(model.TeamCapabilityManageBilling) {
			dto.BaseLimit = &member.BaseLimit
		}
	}
	dto.Capabilities = teamCapabilitiesList(member)
	if user, err := model.GetUserById(member.UserId, false); err == nil {
		dto.Username = user.Username
		dto.DisplayName = user.DisplayName
	}
	if seat != nil {
		dto.SeatId = seat.Id
		dto.SeatStatus = seat.Status
	}
	return dto
}

func CreateTeam(c *gin.Context) {
	userId := c.GetInt("id")
	var req CreateTeamRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		common.ApiErrorT(c, "Invalid parameters")
		return
	}
	user, err := model.GetUserById(userId, true)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	team, err := model.CreateTeamForUser(user, req.Name)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, gin.H{"id": team.Id, "name": team.Name, "status": team.Status})
}

// GetTeamSelf returns the caller's team overview: membership, seat,
// subscription, quota buckets and capabilities (§9.2).
func GetTeamSelf(c *gin.Context) {
	userId := c.GetInt("id")
	runtime, err := model.GetTeamRuntime(userId)
	if err != nil {
		if errors.Is(err, model.ErrTeamMemberNotFound) {
			common.ApiSuccess(c, nil)
		} else {
			common.ApiError(c, err)
		}
		return
	}
	quota := buildTeamQuotaSummary(runtime)
	keyGroups := []string{}
	keyModels := []string{}
	keyAutoGroups := []string{}
	if runtime.Snapshot != nil {
		keyGroups = append(keyGroups, slices.Sorted(maps.Keys(runtime.Snapshot.GroupRatios))...)
		keyGroups = model.FilterTeamAutoGroups(runtime.Snapshot.GroupRatios, keyGroups)
		if runtime.Member.HasCapability(model.TeamCapabilityManageKeys) {
			plan := relaycommon.TeamPlanInfo{AllowedModels: runtime.Snapshot.AllowedModels}
			for _, name := range service.GetGroupsEnabledModels(keyGroups) {
				if plan.ModelAllowed(name) {
					keyModels = append(keyModels, name)
				}
			}
			slices.Sort(keyModels)
			keyAutoGroups = model.FilterTeamAutoGroups(runtime.Snapshot.GroupRatios, setting.GetAutoGroups())
		}
	}
	common.ApiSuccess(c, gin.H{
		"team":                runtime.Team,
		"member":              buildTeamMemberDTO(runtime.Member, runtime.Seat, runtime.Member),
		"seat":                runtime.Seat,
		"subscription":        runtime.Subscription,
		"quota":               quota,
		"key_groups":          keyGroups,
		"key_models":          keyModels,
		"key_auto_groups":     keyAutoGroups,
		"max_key_auto_groups": setting.GetMaxTokenAutoGroups(),
	})
}

func buildTeamQuotaSummary(runtime *model.TeamRuntime) gin.H {
	summary := gin.H{}
	if runtime.Seat != nil {
		summary["seat_cycle_granted"] = runtime.Seat.CycleGranted
		summary["seat_cycle_used"] = runtime.Seat.CycleUsed
		summary["seat_allocated"] = runtime.Seat.AllocatedQuota
		summary["seat_addon_balance"] = runtime.Seat.AddonBalance
	}
	if member := runtime.Member; member != nil {
		summary["member_base_used"] = member.CycleBaseUsed
		summary["member_addon_used"] = member.CycleAddonUsed
		summary["member_base_limit"] = member.BaseLimit
	}
	if runtime.Member.HasCapability(model.TeamCapabilityViewUsage) && runtime.Snapshot != nil && runtime.Snapshot.SharedPoolEnabled {
		if account, err := model.GetOrCreateTeamQuotaAccount(runtime.Team.Id); err == nil {
			summary["pool_cycle_granted"] = account.PoolCycleGranted
			summary["pool_cycle_used"] = account.PoolCycleUsed
			summary["pool_addon_balance"] = account.PoolAddonBalance
		}
	}
	return summary
}

func GetTeam(c *gin.Context) {
	runtime, ok := requireTeamCapability(c, "")
	if !ok {
		return
	}
	common.ApiSuccess(c, gin.H{
		"team":         runtime.Team,
		"subscription": runtime.Subscription,
	})
}

func UpdateTeam(c *gin.Context) {
	runtime, ok := requireTeamCapability(c, "")
	if !ok {
		return
	}
	if runtime.Member.Role != model.TeamRoleOwner && runtime.Member.Role != model.TeamRoleAdmin {
		common.ApiErrorT(c, "You do not have permission to perform this team action")
		return
	}
	var req UpdateTeamRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		common.ApiErrorT(c, "Invalid parameters")
		return
	}
	if err := runtime.Team.Rename(req.Name); err != nil {
		common.ApiError(c, err)
		return
	}
	model.InsertTeamAuditLog(&model.TeamAuditLog{
		TeamId: runtime.Team.Id, ActorId: runtime.Member.UserId, Action: "team.rename",
	})
	common.ApiSuccess(c, gin.H{"name": runtime.Team.Name})
}

func DeleteTeam(c *gin.Context) {
	userId := c.GetInt("id")
	runtime, ok := requireTeamCapability(c, "")
	if !ok {
		return
	}
	if runtime.Member.Role != model.TeamRoleOwner {
		common.ApiErrorT(c, "Only the team owner can dissolve the team")
		return
	}
	if err := model.DissolveTeam(runtime.Team.Id, userId); err != nil {
		common.ApiError(c, err)
		return
	}
	model.InvalidateTeamRuntimeCache(userId)
	common.ApiSuccess(c, nil)
}

func ListTeamMembers(c *gin.Context) {
	runtime, ok := requireTeamCapability(c, "")
	if !ok {
		return
	}
	members, err := model.ListTeamMembers(runtime.Team.Id)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	seats, err := model.ListTeamSeats(runtime.Team.Id)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	seatByMember := make(map[int]*model.TeamSeat, len(seats))
	for _, seat := range seats {
		if seat.MemberId != nil {
			seatByMember[*seat.MemberId] = seat
		}
	}
	dtos := make([]*TeamMemberDTO, 0, len(members))
	for _, member := range members {
		dtos = append(dtos, buildTeamMemberDTO(member, seatByMember[member.Id], runtime.Member))
	}
	common.ApiSuccess(c, dtos)
}

// updateMemberFields applies role/capabilities/model scope/base limit with
// the capability rules of §3.2: admins cannot manage the owner and cannot
// grant capabilities beyond their own.
func updateMemberFields(runtime *model.TeamRuntime, member *model.TeamMember, req *UpdateTeamMemberRequest) error {
	caller := runtime.Member
	if member.Role == model.TeamRoleOwner {
		return common.NewMessage("The team owner cannot be modified")
	}
	if req.Role != nil {
		if caller.Role != model.TeamRoleOwner {
			return common.NewMessage("Only the team owner can change member roles")
		}
		newRole := *req.Role
		if newRole != model.TeamRoleAdmin && newRole != model.TeamRoleMember {
			return common.NewMessage("Invalid team role")
		}
		member.Role = newRole
	}
	if req.Capabilities != nil {
		if !caller.HasCapability(model.TeamCapabilityManageMembers) {
			return common.NewMessage("You do not have permission to perform this team action")
		}
		if caller.Role != model.TeamRoleOwner {
			existing := teamCapabilitiesList(member)
			own := teamCapabilitiesList(caller)
			for _, cap := range req.Capabilities {
				if !slices.Contains(existing, cap) && !slices.Contains(own, cap) {
					return common.NewMessage("Cannot grant capabilities beyond your own")
				}
			}
		}
		data, err := common.Marshal(req.Capabilities)
		if err != nil {
			return err
		}
		member.Capabilities = string(data)
	}
	if req.ModelLimits != nil {
		if !caller.HasCapability(model.TeamCapabilityManageModels) {
			return common.NewMessage("You do not have permission to perform this team action")
		}
		member.ModelLimits = strings.Join(req.ModelLimits, ",")
	}
	if req.BaseLimit != nil {
		if !caller.HasCapability(model.TeamCapabilityManageBilling) {
			return common.NewMessage("You do not have permission to perform this team action")
		}
		if *req.BaseLimit < 0 {
			return common.NewMessage("Base limit cannot be negative")
		}
		member.BaseLimit = *req.BaseLimit
	}
	return nil
}

func UpdateTeamMember(c *gin.Context) {
	runtime, ok := requireTeamCapability(c, "")
	if !ok {
		return
	}
	memberId, ok := parseTeamIdParam(c)
	if !ok {
		return
	}
	var req UpdateTeamMemberRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		common.ApiErrorT(c, "Invalid parameters")
		return
	}
	member, err := model.GetTeamMemberById(runtime.Team.Id, memberId)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	previousCapabilities := member.Capabilities
	if err := updateMemberFields(runtime, member, &req); err != nil {
		common.ApiError(c, err)
		return
	}
	fields := map[string]any{}
	query := model.DB.Model(member).Where("team_id = ? AND role <> ?", runtime.Team.Id, model.TeamRoleOwner)
	if req.Role != nil {
		fields["role"] = member.Role
	}
	if req.Capabilities != nil {
		fields["capabilities"] = member.Capabilities
		if runtime.Member.Role != model.TeamRoleOwner {
			query = query.Where("capabilities = ? OR (capabilities IS NULL AND ? = '')", previousCapabilities, previousCapabilities)
		}
	}
	if req.ModelLimits != nil {
		fields["model_limits"] = member.ModelLimits
	}
	if req.BaseLimit != nil {
		fields["base_limit"] = member.BaseLimit
	}
	if len(fields) == 0 {
		common.ApiSuccess(c, buildTeamMemberDTO(member, nil, runtime.Member))
		return
	}
	if err := query.Updates(fields).Error; err != nil {
		common.ApiError(c, err)
		return
	}
	member, err = model.GetTeamMemberById(runtime.Team.Id, memberId)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	model.InvalidateTeamRuntimeCache(member.UserId)
	model.InsertTeamAuditLog(&model.TeamAuditLog{
		TeamId: runtime.Team.Id, ActorId: runtime.Member.UserId, Action: "member.update",
		TargetType: "member", TargetId: member.Id,
	})
	common.ApiSuccess(c, buildTeamMemberDTO(member, nil, runtime.Member))
}

func RemoveTeamMember(c *gin.Context) {
	runtime, ok := requireTeamCapability(c, model.TeamCapabilityManageMembers)
	if !ok {
		return
	}
	memberId, ok := parseTeamIdParam(c)
	if !ok {
		return
	}
	target, err := model.GetTeamMemberById(runtime.Team.Id, memberId)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	locked, err := model.RemoveTeamMember(runtime.Team.Id, memberId, runtime.Member.UserId)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	if locked {
		service.NotifyTeamSeatLocked(target.UserId, runtime.Team.Name, "threshold")
	}
	common.ApiSuccess(c, nil)
}

func LeaveTeam(c *gin.Context) {
	userId := c.GetInt("id")
	runtime, ok := requireTeamCapability(c, "")
	if !ok {
		return
	}
	if runtime.Member.Role == model.TeamRoleOwner {
		common.ApiErrorT(c, "The team owner cannot leave the team")
		return
	}
	if err := model.LeaveTeam(runtime.Team.Id, userId); err != nil {
		common.ApiError(c, err)
		return
	}
	model.InvalidateTeamRuntimeCache(userId)
	common.ApiSuccess(c, nil)
}

func ListTeamSeats(c *gin.Context) {
	runtime, ok := requireTeamCapability(c, "")
	if !ok {
		return
	}
	seats, err := model.ListTeamSeats(runtime.Team.Id)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	canViewUsage := runtime.Member.HasCapability(model.TeamCapabilityViewUsage)
	result := make([]any, 0, len(seats))
	for _, seat := range seats {
		if canViewUsage || (seat.MemberId != nil && *seat.MemberId == runtime.Member.Id) {
			result = append(result, seat)
			continue
		}
		seatView := gin.H{
			"id": seat.Id, "team_id": seat.TeamId, "seat_index": seat.SeatIndex,
			"status": seat.Status, "member_id": seat.MemberId,
			"start_time": seat.StartTime, "end_time": seat.EndTime,
		}
		if runtime.Member.HasCapability(model.TeamCapabilityManageBilling) {
			seatView["allocated_quota"] = seat.AllocatedQuota
		}
		result = append(result, seatView)
	}
	common.ApiSuccess(c, result)
}

// ActivateTeamMember assigns an available seat to a pending_activation
// member; the seat can be picked explicitly or auto-selected (§9.2).
func ActivateTeamMember(c *gin.Context) {
	runtime, ok := requireTeamCapability(c, model.TeamCapabilityManageMembers)
	if !ok {
		return
	}
	memberId, ok := parseTeamIdParam(c)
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
	if seatId <= 0 {
		common.ApiErrorT(c, "Team has no available seat")
		return
	}
	if err := model.AssignSeatToMember(runtime.Team.Id, memberId, seatId, runtime.Member.UserId); err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, nil)
}
