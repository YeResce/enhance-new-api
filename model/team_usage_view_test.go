package model

import (
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func seedUsageRecord(t *testing.T, requestId string, teamId int, memberId int, quota int64, baseQuota int64, addonQuota int64) {
	t.Helper()
	record := &TeamUsageRecord{
		RequestId: requestId, TeamId: teamId, MemberId: memberId, SeatId: 1,
		Model: "gpt-4o", Group: "default",
		PromptTokens: 100, CompletionTokens: 50, TotalTokens: 150,
		Quota: quota, BaseQuota: baseQuota, AddonQuota: addonQuota,
		Status: TeamUsageStatusConsumed,
	}
	require.NoError(t, DB.Create(record).Error)
}

func TestTeamUsageSummaryAggregates(t *testing.T) {
	truncateTables(t)

	team, _ := setupTeamWithSubscription(t, 1, "Alpha", false, 1)
	owner, err := GetTeamMemberByUserId(1)
	require.NoError(t, err)
	otherTeam, _ := setupTeamWithSubscription(t, 9, "Other", false, 1)
	otherMember, err := GetTeamMemberByUserId(9)
	require.NoError(t, err)

	seedUsageRecord(t, "u1", team.Id, owner.Id, 1_000, 800, 200)
	seedUsageRecord(t, "u2", team.Id, owner.Id, 500, 500, 0)
	seedUsageRecord(t, "u3", otherTeam.Id, otherMember.Id, 9_999, 9_999, 0)

	summary, err := GetTeamUsageSummary(team.Id, 0)
	require.NoError(t, err)
	assert.Equal(t, 2, summary.Requests)
	assert.Equal(t, int64(1_500), summary.Quota)
	assert.Equal(t, int64(1_300), summary.BaseQuota)
	assert.Equal(t, int64(200), summary.AddonQuota)
	assert.Equal(t, int64(300), summary.TotalTokens)

	memberSummary, err := GetTeamUsageSummary(team.Id, owner.Id)
	require.NoError(t, err)
	assert.Equal(t, 2, memberSummary.Requests)
}

func TestTeamMemberUsageRows(t *testing.T) {
	truncateTables(t)

	team, _ := setupTeamWithSubscription(t, 1, "Alpha", false, 1)
	owner, err := GetTeamMemberByUserId(1)
	require.NoError(t, err)
	member2, _ := activateMemberViaInvite(t, team, 1, 10, "memberB")

	seedUsageRecord(t, "m1", team.Id, owner.Id, 700, 700, 0)
	seedUsageRecord(t, "m2", team.Id, member2.Id, 300, 100, 200)

	rows, err := ListTeamMemberUsage(team.Id)
	require.NoError(t, err)
	require.Len(t, rows, 2)

	byMember := map[int]*TeamMemberUsageRow{}
	for _, row := range rows {
		byMember[row.MemberId] = row
	}
	assert.Equal(t, 1, byMember[owner.Id].Requests)
	assert.Equal(t, int64(700), byMember[owner.Id].Quota)
	assert.Equal(t, 1, byMember[member2.Id].Requests)
	assert.Equal(t, int64(300), byMember[member2.Id].Quota)
	assert.Equal(t, int64(200), byMember[member2.Id].AddonQuota)
}

func TestTeamUsageRecordsMemberScope(t *testing.T) {
	truncateTables(t)

	team, _ := setupTeamWithSubscription(t, 1, "Alpha", false, 1)
	owner, err := GetTeamMemberByUserId(1)
	require.NoError(t, err)

	seedUsageRecord(t, "r1", team.Id, owner.Id, 100, 100, 0)
	seedUsageRecord(t, "r2", team.Id, 10, 100, 100, 0)

	records, total, err := ListTeamUsageRecords(team.Id, 0, 0, 10)
	require.NoError(t, err)
	assert.Equal(t, int64(2), total)
	require.Len(t, records, 2)

	scoped, scopedTotal, err := ListTeamUsageRecords(team.Id, owner.Id, 0, 10)
	require.NoError(t, err)
	assert.Equal(t, int64(1), scopedTotal)
	require.Len(t, scoped, 1)
	assert.Equal(t, "r1", scoped[0].RequestId)
}

func TestAdminInvalidateTeamSubscription(t *testing.T) {
	truncateTables(t)

	team, sub := setupTeamWithSubscription(t, 1, "Alpha", false, 1)
	owner, err := GetTeamMemberByUserId(1)
	require.NoError(t, err)
	memberUser := insertTestUser(t, 10, "memberB")
	invitation, err := CreateTeamDirectInvitation(team.Id, owner.UserId, "memberB", TeamRoleMember, nil, nil)
	require.NoError(t, err)
	require.NoError(t, AcceptTeamInvitation(memberUser.Id, invitation.Id))

	require.NoError(t, AdminInvalidateTeamSubscription(team.Id))

	teamAfter, err := GetTeamById(team.Id)
	require.NoError(t, err)
	assert.Equal(t, TeamStatusFrozen, teamAfter.Status)

	// The subscription row is cancelled, not deleted: history stays queryable.
	var cancelled int64
	require.NoError(t, DB.Model(&TeamSubscription{}).Where("id = ? AND status = ?", sub.Id, TeamSubscriptionStatusCancelled).Count(&cancelled).Error)
	assert.Equal(t, int64(1), cancelled)

	member, err := GetTeamMemberByUserId(memberUser.Id)
	require.NoError(t, err)
	assert.Equal(t, TeamMemberStatusSuspended, member.Status)

	// Team keys are disabled on invalidation.
	var enabledTokens int64
	require.NoError(t, DB.Model(&Token{}).Where("team_id = ? AND status = ?", team.Id, common.TokenStatusEnabled).Count(&enabledTokens).Error)
	assert.Equal(t, int64(0), enabledTokens)
}

func TestTeamLedgerListing(t *testing.T) {
	truncateTables(t)

	team, _ := setupTeamWithSubscription(t, 1, "Alpha", false, 1)
	owner, err := GetTeamMemberByUserId(1)
	require.NoError(t, err)
	seatId := firstAvailableSeatId(t, team.Id)
	require.NoError(t, AssignSeatToMember(team.Id, owner.Id, seatId, 1))
	_, err = PreConsumeTeamQuota("ledger-1", team.Id, owner.Id, seatId, 0, "gpt-4o", "default", 1_000)
	require.NoError(t, err)
	require.NoError(t, RefundTeamQuota("ledger-1"))

	entries, total, err := ListTeamLedger(team.Id, 0, 10)
	require.NoError(t, err)
	assert.Equal(t, int64(3), total, "grant + consume + refund ledger entries")

	kinds := map[string]int{}
	for _, entry := range entries {
		kinds[entry.Kind]++
	}
	assert.Equal(t, 1, kinds[TeamLedgerKindGrant])
	assert.Equal(t, 1, kinds[TeamLedgerKindConsume])
	assert.Equal(t, 1, kinds[TeamLedgerKindRefund])
}
