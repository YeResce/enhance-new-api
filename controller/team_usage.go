package controller

import (
	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/gin-gonic/gin"
)

// Team usage views (§9.2, §4.10): owner/administrators with view_usage see
// everyone; plain members only see themselves. No request content, member
// emails or personal balances ever appear in these payloads.

func resolveUsageMemberScope(c *gin.Context, runtime *model.TeamRuntime) (int, bool) {
	if runtime.Member.HasCapability(model.TeamCapabilityViewUsage) {
		return 0, true
	}
	// Plain members: only their own consumption (§4.10 可见性).
	return runtime.Member.Id, true
}

func GetTeamUsageSummary(c *gin.Context) {
	runtime, ok := requireTeamCapability(c, "")
	if !ok {
		return
	}
	memberId, ok := resolveUsageMemberScope(c, runtime)
	if !ok {
		return
	}
	summary, err := model.GetTeamUsageSummary(runtime.Team.Id, memberId)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	payload := gin.H{"summary": summary}
	if memberId == 0 {
		// Team-wide view: quota buckets and seat states (§4.10 view 1).
		if account, err := model.GetOrCreateTeamQuotaAccount(runtime.Team.Id); err == nil {
			payload["pool"] = account
		}
		if counts, err := model.CountTeamSeatsByStatus(runtime.Team.Id); err == nil {
			payload["seats"] = counts
		}
		if runtime.Subscription != nil {
			payload["cycle_start"] = runtime.Subscription.CycleStart
			payload["cycle_end"] = runtime.Subscription.CycleEnd
		}
	}
	common.ApiSuccess(c, payload)
}

func GetTeamUsageMembers(c *gin.Context) {
	runtime, ok := requireTeamCapability(c, model.TeamCapabilityViewUsage)
	if !ok {
		return
	}
	rows, err := model.ListTeamMemberUsage(runtime.Team.Id)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, rows)
}

func GetTeamUsageRecords(c *gin.Context) {
	runtime, ok := requireTeamCapability(c, "")
	if !ok {
		return
	}
	memberId, ok := resolveUsageMemberScope(c, runtime)
	if !ok {
		return
	}
	// Explicit member filter is only honoured within the caller's scope.
	if memberId == 0 {
		if v := c.Query("member_id"); v != "" {
			if id := parseIntSafe(v); id > 0 {
				memberId = id
			}
		}
	}
	pageInfo := common.GetPageQuery(c)
	records, total, err := model.ListTeamUsageRecords(runtime.Team.Id, memberId, pageInfo.GetStartIdx(), pageInfo.GetPageSize())
	if err != nil {
		common.ApiError(c, err)
		return
	}
	pageInfo.SetTotal(int(total))
	pageInfo.SetItems(records)
	common.ApiSuccess(c, pageInfo)
}

func parseIntSafe(v string) int {
	n := 0
	for _, r := range v {
		if r < '0' || r > '9' {
			return 0
		}
		n = n*10 + int(r-'0')
		if n > 1<<30 {
			return 0
		}
	}
	return n
}
