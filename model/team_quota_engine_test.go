package model

import (
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// activateMemberViaInvite activates a fresh member through the direct
// invitation flow and returns the member and seat.
func activateMemberViaInvite(t *testing.T, team *Team, ownerId int, userId int, username string) (*TeamMember, *TeamSeat) {
	t.Helper()
	owner, err := GetTeamMemberByUserId(ownerId)
	require.NoError(t, err)
	insertTestUser(t, userId, username)
	invitation, err := CreateTeamDirectInvitation(team.Id, owner.UserId, username, TeamRoleMember, nil, nil)
	require.NoError(t, err)
	require.NoError(t, AcceptTeamInvitation(userId, invitation.Id))
	member, err := GetTeamMemberByUserId(userId)
	require.NoError(t, err)
	seat, err := GetTeamSeatByMember(team.Id, member.Id)
	require.NoError(t, err)
	return member, seat
}

func TestPreConsumeTeamQuotaIndependentMode(t *testing.T) {
	truncateTables(t)

	team, _ := setupTeamWithSubscription(t, 1, "Alpha", false, 1)
	owner, err := GetTeamMemberByUserId(1)
	require.NoError(t, err)
	require.NoError(t, AssignSeatToMember(team.Id, owner.Id, firstAvailableSeatId(t, team.Id), 1))
	ownerRuntime, err := GetTeamRuntime(1)
	require.NoError(t, err)

	// Base bucket is charged first, add-on second (§5.5 item 2).
	ownerRuntime.Seat.AddonBalance = 1_000_000
	require.NoError(t, DB.Save(ownerRuntime.Seat).Error)

	res, err := PreConsumeTeamQuota("req-1", team.Id, ownerRuntime.Member.Id, ownerRuntime.Seat.Id, 0, "gpt-4o", "default", 2_000_000)
	require.NoError(t, err)
	assert.Equal(t, int64(2_000_000), res.BaseQuota, "base bucket covers the full pre-consume")
	assert.Equal(t, int64(0), res.AddonQuota)
	assert.False(t, res.SharedPool)

	seat, err := GetTeamSeatById(team.Id, ownerRuntime.Seat.Id)
	require.NoError(t, err)
	assert.Equal(t, int64(2_000_000), seat.CycleUsed)
	assert.Equal(t, int64(1_000_000), seat.AddonBalance, "add-on untouched while base has room")

	member, err := GetTeamMemberByUserId(1)
	require.NoError(t, err)
	assert.Equal(t, int64(2_000_000), member.CycleBaseUsed)
	assert.Equal(t, int64(4_000_000), member.CycleStandardTokens, "2M quota = 4M standard tokens")
	assert.Equal(t, 1, member.CycleRequests)

	// Exceed the base bucket: the remaining base plus the full add-on covers
	// exactly one more request.
	seatBefore, err := GetTeamSeatById(team.Id, ownerRuntime.Seat.Id)
	require.NoError(t, err)
	baseAvail := seatBefore.AllocatedQuota - seatBefore.CycleUsed
	require.Greater(t, baseAvail, int64(0))
	_, err = PreConsumeTeamQuota("req-2", team.Id, ownerRuntime.Member.Id, ownerRuntime.Seat.Id, 0, "gpt-4o", "default", baseAvail+1_000_000)
	require.NoError(t, err)
	seat, err = GetTeamSeatById(team.Id, ownerRuntime.Seat.Id)
	require.NoError(t, err)
	assert.Equal(t, int64(0), seat.AddonBalance, "the last chunk came from the add-on bucket")
	assert.Equal(t, seat.AllocatedQuota, seat.CycleUsed, "base bucket fully consumed")

	// Total available exhausted: rejected as a whole (§5.5 item 1).
	_, err = PreConsumeTeamQuota("req-3", team.Id, ownerRuntime.Member.Id, ownerRuntime.Seat.Id, 0, "gpt-4o", "default", 1)
	require.Error(t, err, "insufficient team quota")

	var ledgerCount int64
	require.NoError(t, DB.Model(&TeamQuotaLedger{}).Where("team_id = ? AND kind = ?", team.Id, TeamLedgerKindConsume).Count(&ledgerCount).Error)
	assert.Equal(t, int64(2), ledgerCount)
}

func TestPreConsumeTeamQuotaSharedPoolAndMemberLimit(t *testing.T) {
	truncateTables(t)

	team, _ := setupTeamWithSubscription(t, 1, "Pool", true, 1)
	owner, err := GetTeamMemberByUserId(1)
	require.NoError(t, err)
	require.NoError(t, AssignSeatToMember(team.Id, owner.Id, firstAvailableSeatId(t, team.Id), 1))
	ownerRuntime, err := GetTeamRuntime(1)
	require.NoError(t, err)
	require.True(t, ownerRuntime.Snapshot.SharedPoolEnabled)

	res, err := PreConsumeTeamQuota("pool-1", team.Id, ownerRuntime.Member.Id, ownerRuntime.Seat.Id, 0, "gpt-4o", "default", 3_000_000)
	require.NoError(t, err)
	assert.True(t, res.SharedPool)

	account, err := GetOrCreateTeamQuotaAccount(team.Id)
	require.NoError(t, err)
	assert.Equal(t, int64(3_000_000), account.PoolCycleUsed, "pool base bucket carries consumption")

	// A member cap clamps the usable base (§5.3).
	member, err := GetTeamMemberByUserId(1)
	require.NoError(t, err)
	member.BaseLimit = 4_000_000
	require.NoError(t, DB.Save(member).Error)

	// 4M limit - 3M used → 1M usable base.
	res2, err := PreConsumeTeamQuota("pool-2", team.Id, ownerRuntime.Member.Id, ownerRuntime.Seat.Id, 0, "gpt-4o", "default", 2_000_000)
	require.Error(t, err, "member limit clamps pool usage to 1M while no add-on exists")
	assert.Nil(t, res2)
}

func TestSettleTeamQuotaDelta(t *testing.T) {
	truncateTables(t)

	team, _ := setupTeamWithSubscription(t, 1, "Alpha", false, 1)
	owner, err := GetTeamMemberByUserId(1)
	require.NoError(t, err)
	require.NoError(t, AssignSeatToMember(team.Id, owner.Id, firstAvailableSeatId(t, team.Id), 1))
	ownerRuntime, err := GetTeamRuntime(1)
	require.NoError(t, err)

	_, err = PreConsumeTeamQuota("settle-1", team.Id, ownerRuntime.Member.Id, ownerRuntime.Seat.Id, 0, "gpt-4o", "default", 5_000_000)
	require.NoError(t, err)

	// Actual usage lower than pre-consume: overcharge returns via the
	// recorded split (§5.5 item 3/4).
	res, err := SettleTeamQuotaDelta("settle-1", -2_000_000)
	require.NoError(t, err)
	assert.Equal(t, int64(3_000_000), res.Amount)

	seat, err := GetTeamSeatById(team.Id, ownerRuntime.Seat.Id)
	require.NoError(t, err)
	assert.Equal(t, int64(3_000_000), seat.CycleUsed)

	// Higher actual usage charges the shortfall.
	res, err = SettleTeamQuotaDelta("settle-1", 1_500_000)
	require.NoError(t, err)
	assert.Equal(t, int64(4_500_000), res.Amount)
	seat, err = GetTeamSeatById(team.Id, ownerRuntime.Seat.Id)
	require.NoError(t, err)
	assert.Equal(t, int64(4_500_000), seat.CycleUsed)

	var recordCount int64
	require.NoError(t, DB.Model(&TeamUsageRecord{}).Where("request_id = ?", "settle-1").Count(&recordCount).Error)
	assert.Equal(t, int64(1), recordCount, "settlement updates the same usage record")
}

func TestRefundTeamQuotaIdempotent(t *testing.T) {
	truncateTables(t)

	team, _ := setupTeamWithSubscription(t, 1, "Alpha", false, 1)
	owner, err := GetTeamMemberByUserId(1)
	require.NoError(t, err)
	require.NoError(t, AssignSeatToMember(team.Id, owner.Id, firstAvailableSeatId(t, team.Id), 1))
	ownerRuntime, err := GetTeamRuntime(1)
	require.NoError(t, err)
	ownerRuntime.Seat.AddonBalance = 2_000_000
	require.NoError(t, DB.Save(ownerRuntime.Seat).Error)

	// Pre-consume 12M: 10M base + 2M add-on.
	_, err = PreConsumeTeamQuota("refund-1", team.Id, ownerRuntime.Member.Id, ownerRuntime.Seat.Id, 0, "gpt-4o", "default", 12_000_000)
	require.NoError(t, err)

	require.NoError(t, RefundTeamQuota("refund-1"))

	seat, err := GetTeamSeatById(team.Id, ownerRuntime.Seat.Id)
	require.NoError(t, err)
	assert.Equal(t, int64(0), seat.CycleUsed, "base split fully reversed")
	assert.Equal(t, int64(2_000_000), seat.AddonBalance, "add-on split fully reversed")

	member, err := GetTeamMemberByUserId(1)
	require.NoError(t, err)
	assert.Equal(t, int64(0), member.CycleBaseUsed)
	assert.Equal(t, int64(0), member.CycleStandardTokens)

	// Refunding again must not double-credit (request id idempotency, §5.5).
	require.NoError(t, RefundTeamQuota("refund-1"))
	seat, err = GetTeamSeatById(team.Id, ownerRuntime.Seat.Id)
	require.NoError(t, err)
	assert.Equal(t, int64(0), seat.CycleUsed)
}

func TestAdjustTeamSeatAllocation(t *testing.T) {
	truncateTables(t)

	team, _ := setupTeamWithSubscription(t, 1, "Alpha", false, 1)
	owner, err := GetTeamMemberByUserId(1)
	require.NoError(t, err)
	require.NoError(t, AssignSeatToMember(team.Id, owner.Id, firstAvailableSeatId(t, team.Id), 1))
	ownerRuntime, err := GetTeamRuntime(1)
	require.NoError(t, err)

	// Consume 5M, then move the allocation to exactly the used amount.
	_, err = PreConsumeTeamQuota("alloc-1", team.Id, ownerRuntime.Member.Id, ownerRuntime.Seat.Id, 0, "gpt-4o", "default", 5_000_000)
	require.NoError(t, err)

	require.NoError(t, AdjustTeamSeatAllocation(team.Id, ownerRuntime.Seat.Id, 5_000_000, 1))
	seat, err := GetTeamSeatById(team.Id, ownerRuntime.Seat.Id)
	require.NoError(t, err)
	assert.Equal(t, int64(5_000_000), seat.AllocatedQuota)

	err = AdjustTeamSeatAllocation(team.Id, ownerRuntime.Seat.Id, 4_999_999, 1)
	require.Error(t, err, "allocation below used quota is rejected (§5.4)")

	err = AdjustTeamSeatAllocation(team.Id, ownerRuntime.Seat.Id, testTeamQuotaPerSeat+1, 1)
	require.Error(t, err, "allocation above the seat grant is rejected (total stays unchanged)")
}

func TestSetTeamMemberBaseLimit(t *testing.T) {
	truncateTables(t)

	team, _ := setupTeamWithSubscription(t, 1, "Alpha", false, 1)
	owner, err := GetTeamMemberByUserId(1)
	require.NoError(t, err)
	require.NoError(t, AssignSeatToMember(team.Id, owner.Id, firstAvailableSeatId(t, team.Id), 1))
	ownerRuntime, err := GetTeamRuntime(1)
	require.NoError(t, err)

	_, err = PreConsumeTeamQuota("limit-1", team.Id, ownerRuntime.Member.Id, ownerRuntime.Seat.Id, 0, "gpt-4o", "default", 3_000_000)
	require.NoError(t, err)

	member, err := GetTeamMemberByUserId(1)
	require.NoError(t, err)

	err = SetTeamMemberBaseLimit(team.Id, member.Id, 2_999_999, 1)
	require.Error(t, err, "limit below used quota is rejected")

	require.NoError(t, SetTeamMemberBaseLimit(team.Id, member.Id, 8_000_000, 1))
	updated, err := GetTeamMemberByUserId(1)
	require.NoError(t, err)
	assert.Equal(t, int64(8_000_000), updated.BaseLimit)

	err = SetTeamMemberBaseLimit(team.Id, member.Id, testTeamQuotaPerSeat+1, 1)
	require.Error(t, err, "limit above the seat allocation is rejected")
}

func TestResetDueTeamCycles(t *testing.T) {
	truncateTables(t)

	team, sub := setupTeamWithSubscription(t, 1, "Alpha", false, 2)
	owner, err := GetTeamMemberByUserId(1)
	require.NoError(t, err)
	require.NoError(t, AssignSeatToMember(team.Id, owner.Id, firstAvailableSeatId(t, team.Id), 1))
	ownerRuntime, err := GetTeamRuntime(1)
	require.NoError(t, err)

	_, err = PreConsumeTeamQuota("reset-1", team.Id, ownerRuntime.Member.Id, ownerRuntime.Seat.Id, 0, "gpt-4o", "default", 7_000_000)
	require.NoError(t, err)

	// Simulate a renewal one cycle out, then age the current cycle past its
	// end so the reset task advances it. Renewal also extends active seats.
	agedCycleEnd := common.GetTimestamp() - 60
	require.NoError(t, DB.Model(&TeamSubscription{}).Where("id = ?", sub.Id).
		Updates(map[string]any{
			"end_time":  sub.CycleEnd + 30*24*3600,
			"cycle_end": agedCycleEnd,
		}).Error)
	require.NoError(t, DB.Model(&TeamSeat{}).Where("team_id = ? AND status = ?", team.Id, TeamSeatStatusActive).
		Update("end_time", sub.CycleEnd+30*24*3600).Error)

	reset, err := ResetDueTeamCycles(10)
	require.NoError(t, err)
	assert.Equal(t, 1, reset)

	subAfter, err := GetRunningTeamSubscriptionByTeamId(team.Id)
	require.NoError(t, err)
	assert.Equal(t, agedCycleEnd, subAfter.CycleStart, "new cycle starts where the old one ended")
	assert.Greater(t, subAfter.CycleEnd, agedCycleEnd)
	assert.Equal(t, agedCycleEnd, subAfter.LastResetCycleEnd, "idempotency marker records the reset")

	seat, err := GetTeamSeatById(team.Id, ownerRuntime.Seat.Id)
	require.NoError(t, err)
	assert.Equal(t, testTeamQuotaPerSeat, seat.CycleGranted, "active seat restores full Q")
	assert.Equal(t, int64(0), seat.CycleUsed)

	member, err := GetTeamMemberByUserId(1)
	require.NoError(t, err)
	assert.Equal(t, int64(0), member.CycleBaseUsed)

	// Second run is a no-op.
	resetAgain, err := ResetDueTeamCycles(10)
	require.NoError(t, err)
	assert.Equal(t, 0, resetAgain)
}

func TestResetDueTeamCyclesExpiresUnrenewedSeats(t *testing.T) {
	truncateTables(t)

	team, sub := setupTeamWithSubscription(t, 1, "Alpha", false, 3)
	owner, err := GetTeamMemberByUserId(1)
	require.NoError(t, err)
	require.NoError(t, AssignSeatToMember(team.Id, owner.Id, firstAvailableSeatId(t, team.Id), 1))

	// Renewal one cycle out; the owner seat is renewed with it. The two
	// unactivated seats keep the old cycle end and are refunded separately —
	// the reset only restores active seats (§4.4).
	oldEnd := sub.CycleEnd
	require.NoError(t, DB.Model(&TeamSubscription{}).Where("id = ?", sub.Id).
		Updates(map[string]any{
			"end_time":  oldEnd + 30*24*3600,
			"cycle_end": common.GetTimestamp() - 60,
		}).Error)
	require.NoError(t, DB.Model(&TeamSeat{}).Where("team_id = ? AND status = ?", team.Id, TeamSeatStatusActive).
		Update("end_time", oldEnd+30*24*3600).Error)

	reset, err := ResetDueTeamCycles(10)
	require.NoError(t, err)
	assert.Equal(t, 1, reset)

	seatsAfter, err := ListTeamSeats(team.Id)
	require.NoError(t, err)
	statusCount := map[string]int{}
	for _, seat := range seatsAfter {
		statusCount[seat.Status]++
	}
	assert.Equal(t, 1, statusCount[TeamSeatStatusActive])
	assert.Equal(t, 2, statusCount[TeamSeatStatusAvailable], "unactivated seats stay available for refunds")
}

func firstAvailableSeatId(t *testing.T, teamId int) int {
	t.Helper()
	seats, err := ListTeamSeats(teamId)
	require.NoError(t, err)
	for _, seat := range seats {
		if seat.Status == TeamSeatStatusAvailable {
			return seat.Id
		}
	}
	t.Fatal("no available seat in fixture")
	return 0
}
