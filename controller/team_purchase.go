package controller

import (
	"fmt"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service"
	"github.com/gin-gonic/gin"
)

type PurchaseTeamSeatsRequest struct {
	TeamId int `json:"team_id"`
	PlanId int `json:"plan_id"`
	Seats  int `json:"seats"`
}

type RenewTeamRequest struct {
	TeamId int `json:"team_id"`
}

type PurchaseTeamPackRequest struct {
	TeamId int `json:"team_id"`
	PackId int `json:"pack_id"`
	SeatId int `json:"seat_id"`
}

type AdminTeamPlanRequest struct {
	Plan model.TeamPlan `json:"plan"`
}

type AdminTeamPackRequest struct {
	Pack model.TeamQuotaPack `json:"pack"`
}

// ---- User APIs ----

// GetTeamPlans serves the public plan marketplace (§9.2, §10.2).
func GetTeamPlans(c *gin.Context) {
	if !requirePaymentCompliance(c) {
		return
	}
	plans, err := model.ListEnabledTeamPlans()
	if err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, plans)
}

func GetTeamSubscription(c *gin.Context) {
	runtime, ok := requireTeamCapability(c, "")
	if !ok {
		return
	}
	orders, _, err := model.ListTeamOrders(runtime.Team.Id, 0, 50)
	if err != nil {
		orders = nil
	}
	common.ApiSuccess(c, gin.H{
		"subscription": runtime.Subscription,
		"plan":         runtime.Snapshot,
		"orders":       orders,
	})
}

// AdjustSeatAllocation updates an active seat's allocation within its grant
// (§9.2 POST /api/team/seats/:id/allocation, manage_billing).
func AdjustSeatAllocation(c *gin.Context) {
	runtime, ok := requireTeamCapability(c, model.TeamCapabilityManageBilling)
	if !ok {
		return
	}
	seatId, ok := parseTeamIdParam(c)
	if !ok {
		return
	}
	var req struct {
		Quota int64 `json:"quota"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		common.ApiErrorT(c, "Invalid parameters")
		return
	}
	if err := model.AdjustTeamSeatAllocation(runtime.Team.Id, seatId, req.Quota, runtime.Member.UserId); err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, nil)
}

// SetMemberBaseLimit updates a member's base quota cap (§9.2 PATCH member,
// manage_billing path). The generic member PATCH already supports it; this
// endpoint exists for the usage view's quota button (§10.2).
func SetMemberBaseLimit(c *gin.Context) {
	runtime, ok := requireTeamCapability(c, model.TeamCapabilityManageBilling)
	if !ok {
		return
	}
	memberId, ok := parseTeamIdParam(c)
	if !ok {
		return
	}
	var req struct {
		BaseLimit int64 `json:"base_limit"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		common.ApiErrorT(c, "Invalid parameters")
		return
	}
	if err := model.SetTeamMemberBaseLimit(runtime.Team.Id, memberId, req.BaseLimit, runtime.Member.UserId); err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, nil)
}

func PurchaseTeamSeats(c *gin.Context) {
	if !requirePaymentCompliance(c) {
		return
	}
	userId := c.GetInt("id")
	var req PurchaseTeamSeatsRequest
	if err := c.ShouldBindJSON(&req); err != nil || req.PlanId <= 0 || req.Seats <= 0 {
		common.ApiErrorT(c, "Invalid parameters")
		return
	}
	// Team identity comes from membership; a client-provided team id is only
	// accepted when the payer manages billing there (§12).
	runtime, ok := requireTeamCapabilityForTeam(c, model.TeamCapabilityManageBilling, req.TeamId)
	if !ok {
		return
	}
	money, err := model.PurchaseTeamSeatsWithBalance(userId, runtime.Team.Id, req.PlanId, req.Seats)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	service.NotifyTeamPurchase(userId, fmt.Sprintf("%s: %d seats, $%.2f", runtime.Team.Name, req.Seats, money))
	common.ApiSuccess(c, gin.H{"money": money})
}

func RenewTeamSubscription(c *gin.Context) {
	if !requirePaymentCompliance(c) {
		return
	}
	userId := c.GetInt("id")
	var req RenewTeamRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		common.ApiErrorT(c, "Invalid parameters")
		return
	}
	runtime, ok := requireTeamCapabilityForTeam(c, model.TeamCapabilityManageBilling, req.TeamId)
	if !ok {
		return
	}
	money, err := model.RenewTeamSubscription(userId, runtime.Team.Id)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	service.NotifyTeamPurchase(userId, fmt.Sprintf("%s renewal: $%.2f", runtime.Team.Name, money))
	common.ApiSuccess(c, gin.H{"money": money})
}

func ListTeamPacks(c *gin.Context) {
	runtime, ok := requireTeamCapability(c, "")
	if !ok {
		return
	}
	if !requirePaymentCompliance(c) {
		return
	}
	packs, err := model.ListEnabledTeamQuotaPacks()
	if err != nil {
		common.ApiError(c, err)
		return
	}
	sharedPool := runtime.Snapshot != nil && runtime.Snapshot.SharedPoolEnabled
	common.ApiSuccess(c, gin.H{"packs": packs, "shared_pool": sharedPool})
}

func PurchaseTeamPack(c *gin.Context) {
	if !requirePaymentCompliance(c) {
		return
	}
	userId := c.GetInt("id")
	var req PurchaseTeamPackRequest
	if err := c.ShouldBindJSON(&req); err != nil || req.PackId <= 0 {
		common.ApiErrorT(c, "Invalid parameters")
		return
	}
	runtime, ok := requireTeamCapabilityForTeam(c, model.TeamCapabilityManageBilling, req.TeamId)
	if !ok {
		return
	}
	if err := model.PurchaseTeamQuotaPackWithBalance(userId, runtime.Team.Id, req.PackId, req.SeatId); err != nil {
		common.ApiError(c, err)
		return
	}
	service.NotifyTeamPurchase(userId, fmt.Sprintf("%s add-on pack #%d", runtime.Team.Name, req.PackId))
	common.ApiSuccess(c, nil)
}

// requireTeamCapabilityForTeam checks the capability against the team the
// caller belongs to. A team id in the payload must match the caller's own
// membership; team ids are never taken from the client otherwise (§12).
func requireTeamCapabilityForTeam(c *gin.Context, capability string, teamId int) (*model.TeamRuntime, bool) {
	runtime, ok := requireTeamCapability(c, capability)
	if !ok {
		return nil, false
	}
	if teamId > 0 && teamId != runtime.Team.Id {
		common.ApiErrorT(c, "You are not a member of any team")
		return nil, false
	}
	return runtime, true
}

// ---- Admin APIs (§9.3) ----

func AdminListTeamPlans(c *gin.Context) {
	plans, err := model.ListAllTeamPlans()
	if err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, plans)
}

func AdminCreateTeamPlan(c *gin.Context) {
	if !requirePaymentCompliance(c) {
		return
	}
	var req AdminTeamPlanRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		common.ApiErrorT(c, "Invalid parameters")
		return
	}
	plan := req.Plan
	plan.Id = 0
	if err := plan.Insert(); err != nil {
		common.ApiError(c, err)
		return
	}
	model.InsertTeamAuditLog(&model.TeamAuditLog{
		TeamId: 0, ActorId: c.GetInt("id"), Action: "admin.team_plan.create",
		TargetType: "team_plan", TargetId: plan.Id,
	})
	common.ApiSuccess(c, plan)
}

func AdminUpdateTeamPlan(c *gin.Context) {
	if !requirePaymentCompliance(c) {
		return
	}
	planId, ok := parseTeamIdParam(c)
	if !ok {
		return
	}
	var req AdminTeamPlanRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		common.ApiErrorT(c, "Invalid parameters")
		return
	}
	plan, err := model.GetTeamPlanById(planId)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	updated := req.Plan
	updated.Id = plan.Id
	updated.CreatedAt = plan.CreatedAt
	if err := updated.Update(); err != nil {
		common.ApiError(c, err)
		return
	}
	model.InsertTeamAuditLog(&model.TeamAuditLog{
		TeamId: 0, ActorId: c.GetInt("id"), Action: "admin.team_plan.update",
		TargetType: "team_plan", TargetId: plan.Id,
	})
	common.ApiSuccess(c, &updated)
}

func AdminUpdateTeamPlanStatus(c *gin.Context) {
	planId, ok := parseTeamIdParam(c)
	if !ok {
		return
	}
	var req struct {
		Enabled bool `json:"enabled"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		common.ApiErrorT(c, "Invalid parameters")
		return
	}
	plan, err := model.GetTeamPlanById(planId)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	plan.Enabled = req.Enabled
	if err := plan.Update(); err != nil {
		common.ApiError(c, err)
		return
	}
	model.InsertTeamAuditLog(&model.TeamAuditLog{
		TeamId: 0, ActorId: c.GetInt("id"), Action: "admin.team_plan.status",
		TargetType: "team_plan", TargetId: plan.Id,
		Detail: fmt.Sprintf("enabled=%v", req.Enabled),
	})
	common.ApiSuccess(c, plan)
}

func AdminListTeamQuotaPacks(c *gin.Context) {
	packs, err := model.ListAllTeamQuotaPacks()
	if err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, packs)
}

func AdminCreateTeamQuotaPack(c *gin.Context) {
	if !requirePaymentCompliance(c) {
		return
	}
	var req AdminTeamPackRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		common.ApiErrorT(c, "Invalid parameters")
		return
	}
	pack := req.Pack
	pack.Id = 0
	if err := pack.Insert(); err != nil {
		common.ApiError(c, err)
		return
	}
	model.InsertTeamAuditLog(&model.TeamAuditLog{
		TeamId: 0, ActorId: c.GetInt("id"), Action: "admin.team_pack.create",
		TargetType: "team_pack", TargetId: pack.Id,
	})
	common.ApiSuccess(c, pack)
}

func AdminUpdateTeamQuotaPack(c *gin.Context) {
	if !requirePaymentCompliance(c) {
		return
	}
	packId, ok := parseTeamIdParam(c)
	if !ok {
		return
	}
	var req AdminTeamPackRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		common.ApiErrorT(c, "Invalid parameters")
		return
	}
	pack, err := model.GetTeamQuotaPackById(packId)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	updated := req.Pack
	updated.Id = pack.Id
	updated.CreatedAt = pack.CreatedAt
	if err := updated.Update(); err != nil {
		common.ApiError(c, err)
		return
	}
	model.InsertTeamAuditLog(&model.TeamAuditLog{
		TeamId: 0, ActorId: c.GetInt("id"), Action: "admin.team_pack.update",
		TargetType: "team_pack", TargetId: pack.Id,
	})
	common.ApiSuccess(c, &updated)
}

func AdminDeleteTeamQuotaPack(c *gin.Context) {
	packId, ok := parseTeamIdParam(c)
	if !ok {
		return
	}
	if err := model.DeleteTeamQuotaPack(packId); err != nil {
		common.ApiError(c, err)
		return
	}
	model.InsertTeamAuditLog(&model.TeamAuditLog{
		TeamId: 0, ActorId: c.GetInt("id"), Action: "admin.team_pack.delete",
		TargetType: "team_pack", TargetId: packId,
	})
	common.ApiSuccess(c, nil)
}
