package model

import (
	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
)

// Usage view queries (TEAM_SUBSCRIPTION_PLAN.md §4.10). All aggregates run on
// team_usage_records in the main database, never on the log database, so the
// ClickHouse schema stays untouched (§7.4).

// TeamUsageSummary aggregates one team's current-cycle consumption.
type TeamUsageSummary struct {
	Requests         int   `json:"requests"`
	PromptTokens     int64 `json:"prompt_tokens"`
	CompletionTokens int64 `json:"completion_tokens"`
	TotalTokens      int64 `json:"total_tokens"`
	Quota            int64 `json:"quota"`
	BaseQuota        int64 `json:"base_quota"`
	AddonQuota       int64 `json:"addon_quota"`
}

// GetTeamUsageSummary sums settled consumption over an optional member scope.
func GetTeamUsageSummary(teamId int, memberId int) (*TeamUsageSummary, error) {
	summary := &TeamUsageSummary{}
	query := DB.Model(&TeamUsageRecord{}).
		Select("count(*) as requests, "+
			"coalesce(sum(prompt_tokens), 0) as prompt_tokens, "+
			"coalesce(sum(completion_tokens), 0) as completion_tokens, "+
			"coalesce(sum(total_tokens), 0) as total_tokens, "+
			"coalesce(sum(quota), 0) as quota, "+
			"coalesce(sum(base_quota), 0) as base_quota, "+
			"coalesce(sum(addon_quota), 0) as addon_quota").
		Where("team_id = ? AND status = ?", teamId, TeamUsageStatusConsumed)
	if memberId > 0 {
		query = query.Where("member_id = ?", memberId)
	}
	if err := query.Scan(summary).Error; err != nil {
		return nil, err
	}
	return summary, nil
}

// TeamMemberUsageRow is one row of the per-member usage view.
type TeamMemberUsageRow struct {
	MemberId       int   `json:"member_id"`
	Requests       int   `json:"requests"`
	TotalTokens    int64 `json:"total_tokens"`
	Quota          int64 `json:"quota"`
	BaseQuota      int64 `json:"base_quota"`
	AddonQuota     int64 `json:"addon_quota"`
	StandardTokens int64 `json:"standard_tokens"`
	CycleBaseUsed  int64 `json:"cycle_base_used"`
	CycleAddonUsed int64 `json:"cycle_addon_used"`
	BaseLimit      int64 `json:"base_limit"`
}

// ListTeamMemberUsage aggregates per-member consumption from both the usage
// records and the member counters (§4.10 view 2).
func ListTeamMemberUsage(teamId int) ([]*TeamMemberUsageRow, error) {
	members, err := ListTeamMembers(teamId)
	if err != nil {
		return nil, err
	}
	var records []*TeamMemberUsageRow
	if err := DB.Model(&TeamUsageRecord{}).
		Select("member_id, count(*) as requests, "+
			"coalesce(sum(total_tokens), 0) as total_tokens, "+
			"coalesce(sum(quota), 0) as quota, "+
			"coalesce(sum(base_quota), 0) as base_quota, "+
			"coalesce(sum(addon_quota), 0) as addon_quota").
		Where("team_id = ? AND status = ?", teamId, TeamUsageStatusConsumed).
		Group("member_id").
		Scan(&records).Error; err != nil {
		return nil, err
	}
	byMember := make(map[int]*TeamMemberUsageRow, len(records))
	for _, row := range records {
		byMember[row.MemberId] = row
	}
	rows := make([]*TeamMemberUsageRow, 0, len(members))
	for _, member := range members {
		row := &TeamMemberUsageRow{
			MemberId:       member.Id,
			StandardTokens: member.CycleStandardTokens,
			CycleBaseUsed:  member.CycleBaseUsed,
			CycleAddonUsed: member.CycleAddonUsed,
			BaseLimit:      member.BaseLimit,
		}
		if record, ok := byMember[member.Id]; ok {
			row.Requests = record.Requests
			row.TotalTokens = record.TotalTokens
			row.Quota = record.Quota
			row.BaseQuota = record.BaseQuota
			row.AddonQuota = record.AddonQuota
		}
		rows = append(rows, row)
	}
	return rows, nil
}

// ListTeamUsageRecords pages the per-request view; memberId > 0 restricts to
// one member (own-usage visibility, §4.10).
func ListTeamUsageRecords(teamId int, memberId int, startIdx int, num int) ([]*TeamUsageRecord, int64, error) {
	query := func(db *gorm.DB) *gorm.DB {
		db = db.Where("team_id = ?", teamId)
		if memberId > 0 {
			db = db.Where("member_id = ?", memberId)
		}
		return db
	}
	var total int64
	if err := query(DB.Model(&TeamUsageRecord{})).Count(&total).Error; err != nil {
		return nil, 0, err
	}
	var records []*TeamUsageRecord
	if err := query(DB).Order("id desc").Limit(num).Offset(startIdx).Find(&records).Error; err != nil {
		return nil, 0, err
	}
	return records, total, nil
}

// ListTeamLedger pages the reconciliation ledger (§9.3).
func ListTeamLedger(teamId int, startIdx int, num int) ([]*TeamQuotaLedger, int64, error) {
	var total int64
	if err := DB.Model(&TeamQuotaLedger{}).Where("team_id = ?", teamId).Count(&total).Error; err != nil {
		return nil, 0, err
	}
	var ledger []*TeamQuotaLedger
	if err := DB.Where("team_id = ?", teamId).Order("id desc").Limit(num).Offset(startIdx).Find(&ledger).Error; err != nil {
		return nil, 0, err
	}
	return ledger, total, nil
}

// ListExpiringTeamSubscriptions returns running subscriptions that end within
// the given number of seconds, for the expiry reminder task (§11.1).
func ListExpiringTeamSubscriptions(withinSeconds int64) ([]*TeamSubscription, error) {
	if withinSeconds <= 0 {
		withinSeconds = 7 * 24 * 3600
	}
	now := common.GetTimestamp()
	var subs []*TeamSubscription
	err := DB.Where("status = ? AND end_time > ? AND end_time <= ?",
		TeamSubscriptionStatusActive, now, now+withinSeconds).
		Order("id").Find(&subs).Error
	return subs, err
}
