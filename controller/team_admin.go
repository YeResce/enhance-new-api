package controller

import (
	"fmt"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

// Platform administration for teams (§9.3): 平台管理员与团队管理员边界见
// §3.3 — admins see teams and display names only, every write is audited.

type AdminAdjustTeamQuotaRequest struct {
	TeamId int    `json:"team_id"`
	Quota  int64  `json:"quota"`
	Reason string `json:"reason"`
}

type AdminTeamQueryRequest struct {
	Keyword string `json:"keyword"`
}

// AdminListTeams lists and searches teams (display names only).
func AdminListTeams(c *gin.Context) {
	pageInfo := common.GetPageQuery(c)
	keyword := c.Query("keyword")
	query := model.DB.Model(&model.Team{})
	if keyword != "" {
		pattern := "%" + keyword + "%"
		query = query.Where("name LIKE ?", pattern)
	}
	var total int64
	if err := query.Count(&total).Error; err != nil {
		common.ApiError(c, err)
		return
	}
	var teams []*model.Team
	if err := query.Order("id desc").Limit(pageInfo.GetPageSize()).Offset(pageInfo.GetStartIdx()).Find(&teams).Error; err != nil {
		common.ApiError(c, err)
		return
	}
	pageInfo.SetTotal(int(total))
	pageInfo.SetItems(teams)
	common.ApiSuccess(c, pageInfo)
}

// AdminGetTeam returns the full team detail: members (display names), seats,
// subscription, quota account and recent orders.
func AdminGetTeam(c *gin.Context) {
	teamId, ok := parseTeamIdParam(c)
	if !ok {
		return
	}
	team, err := model.GetTeamById(teamId)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	members, err := model.ListTeamMembers(teamId)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	memberDTOs := make([]*TeamMemberDTO, 0, len(members))
	for _, member := range members {
		memberDTOs = append(memberDTOs, buildTeamMemberDTO(member, nil, member))
	}
	seats, _ := model.ListTeamSeats(teamId)
	subscription, _ := model.GetRunningTeamSubscriptionByTeamId(teamId)
	account, _ := model.GetOrCreateTeamQuotaAccount(teamId)
	orders, _, _ := model.ListTeamOrders(teamId, 0, 50)

	common.ApiSuccess(c, gin.H{
		"team":         team,
		"members":      memberDTOs,
		"seats":        seats,
		"subscription": subscription,
		"quota":        account,
		"orders":       orders,
	})
}

// AdminAdjustTeamQuota compensates a team's pool add-on balance (§4.7, §5.1).
// The reason is mandatory and the operation is audited (§12).
func AdminAdjustTeamQuota(c *gin.Context) {
	adminId := c.GetInt("id")
	var req AdminAdjustTeamQuotaRequest
	if err := c.ShouldBindJSON(&req); err != nil || req.TeamId <= 0 {
		common.ApiErrorT(c, "Invalid parameters")
		return
	}
	if req.Reason == "" {
		common.ApiErrorT(c, "A reason is required to adjust team quota")
		return
	}
	if req.Quota == 0 {
		common.ApiErrorT(c, "Invalid parameters")
		return
	}
	team, err := model.GetTeamById(req.TeamId)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	err = model.DB.Transaction(func(tx *gorm.DB) error {
		account, err := model.GetTeamQuotaAccountForUpdate(tx, team.Id)
		if err != nil {
			return err
		}
		account.PoolAddonBalance += req.Quota
		if account.PoolAddonBalance < 0 {
			return common.NewMessage("Adjustment would drive the team balance negative")
		}
		if err := tx.Save(account).Error; err != nil {
			return err
		}
		return tx.Create(&model.TeamQuotaLedger{
			TeamId:       team.Id,
			Delta:        req.Quota,
			BalanceAfter: account.PoolAddonBalance,
			Kind:         model.TeamLedgerKindAdjust,
			OperatorId:   adminId,
			Note:         req.Reason,
		}).Error
	})
	if err != nil {
		common.ApiError(c, err)
		return
	}
	model.InsertTeamAuditLog(&model.TeamAuditLog{
		TeamId: team.Id, ActorId: adminId, Action: "admin.quota_adjust",
		Detail: fmt.Sprintf("quota=%d reason=%s", req.Quota, req.Reason),
	})
	common.ApiSuccess(c, nil)
}

// AdminInvalidateTeamSubscription cancels a team's running subscription and
// freezes the team (admin-side force expiry, §9.3).
func AdminInvalidateTeamSubscription(c *gin.Context) {
	adminId := c.GetInt("id")
	teamId, ok := parseTeamIdParam(c)
	if !ok {
		return
	}
	if _, err := model.GetTeamById(teamId); err != nil {
		common.ApiError(c, err)
		return
	}
	if err := model.AdminInvalidateTeamSubscription(teamId); err != nil {
		common.ApiError(c, err)
		return
	}
	model.InsertTeamAuditLog(&model.TeamAuditLog{
		TeamId: teamId, ActorId: adminId, Action: "admin.subscription_invalidate",
	})
	common.ApiSuccess(c, nil)
}

func AdminGetTeamLedger(c *gin.Context) {
	teamId, ok := parseTeamIdParam(c)
	if !ok {
		return
	}
	pageInfo := common.GetPageQuery(c)
	ledger, total, err := model.ListTeamLedger(teamId, pageInfo.GetStartIdx(), pageInfo.GetPageSize())
	if err != nil {
		common.ApiError(c, err)
		return
	}
	pageInfo.SetTotal(int(total))
	pageInfo.SetItems(ledger)
	common.ApiSuccess(c, pageInfo)
}
