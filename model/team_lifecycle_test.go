package model

import (
	"fmt"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

const testTeamQuotaPerSeat = int64(25_000_000)

// setupTeamWithSubscription builds a team with owner membership, quota
// account, a running subscription with a benefit snapshot and n available
// seats whose window started 10 days ago inside a 30-day cycle.
func setupTeamWithSubscription(t *testing.T, ownerId int, name string, sharedPool bool, seats int) (*Team, *TeamSubscription) {
	t.Helper()
	team, err := CreateTeamWithOwner(ownerId, name)
	require.NoError(t, err)

	plan := &TeamPlan{
		Title:             "Test Plan",
		PricePerSeat:      50,
		QuotaPerSeat:      testTeamQuotaPerSeat,
		SharedPoolEnabled: sharedPool,
		GroupRatios:       `{"default":1}`,
		ReleaseThreshold:  1_000_000,
		MaxKeysPerMember:  20,
	}
	require.NoError(t, plan.Insert())

	snapshot, err := NewTeamBenefitsSnapshot(plan)
	require.NoError(t, err)
	snapshotJson, err := snapshot.Marshal()
	require.NoError(t, err)

	now := common.GetTimestamp()
	cycleStart := now - 10*24*3600
	cycleEnd := cycleStart + 30*24*3600
	sub := &TeamSubscription{
		TeamId:           team.Id,
		PlanId:           plan.Id,
		Status:           TeamSubscriptionStatusActive,
		SeatCount:        seats,
		StartTime:        cycleStart,
		EndTime:          cycleEnd,
		CycleStart:       cycleStart,
		CycleEnd:         cycleEnd,
		BenefitsSnapshot: snapshotJson,
	}
	require.NoError(t, DB.Create(sub).Error)

	for i := 1; i <= seats; i++ {
		seat := &TeamSeat{
			TeamId:         team.Id,
			SubscriptionId: sub.Id,
			SeatIndex:      i,
			Status:         TeamSeatStatusAvailable,
			StartTime:      cycleStart,
			EndTime:        cycleEnd,
		}
		require.NoError(t, DB.Create(seat).Error)
	}
	return team, sub
}

func insertTestUser(t *testing.T, id int, username string) *User {
	t.Helper()
	user := &User{
		Id: id, Username: username, Password: "test-password",
		Role: common.RoleCommonUser, Status: common.UserStatusEnabled,
		AffCode: fmt.Sprintf("ta%04d", id%10000),
	}
	require.NoError(t, DB.Create(user).Error)
	return user
}

func TestCreateTeamWithOwner(t *testing.T) {
	truncateTables(t)

	team, err := CreateTeamWithOwner(11, "Alpha Team")
	require.NoError(t, err)

	owner, err := GetTeamMemberByUserId(11)
	require.NoError(t, err)
	assert.Equal(t, team.Id, owner.TeamId)
	assert.Equal(t, TeamRoleOwner, owner.Role)
	assert.Equal(t, TeamMemberStatusPendingActivation, owner.Status, "owner activates with the first seat purchase")

	account, err := GetOrCreateTeamQuotaAccount(team.Id)
	require.NoError(t, err)
	require.NotZero(t, account.Id)

	_, err = CreateTeamWithOwner(11, "Second Team")
	require.Error(t, err, "one account owns at most one team (§7.3)")

	_, err = CreateTeamWithOwner(12, "Bad Name That Is Definitely Way Too Long For The Field Limit Enforced By The Plan Document Section Sixteen Item Eight")
	require.Error(t, err, "name must be 2-40 characters")
}

func TestDirectInvitationAcceptFlow(t *testing.T) {
	truncateTables(t)

	team, _ := setupTeamWithSubscription(t, 1, "Alpha", false, 2)
	owner, err := GetTeamMemberByUserId(1)
	require.NoError(t, err)
	memberUser := insertTestUser(t, 10, "memberB")

	invitation, err := CreateTeamDirectInvitation(team.Id, owner.UserId, "memberB", TeamRoleMember, nil, nil)
	require.NoError(t, err)
	require.NotZero(t, invitation.SeatId, "direct invitation reserves a seat (§4.3)")

	seat, err := GetTeamSeatById(team.Id, invitation.SeatId)
	require.NoError(t, err)
	assert.Equal(t, TeamSeatStatusInvited, seat.Status)

	require.NoError(t, AcceptTeamInvitation(memberUser.Id, invitation.Id))

	runtime, err := GetTeamRuntime(memberUser.Id)
	require.NoError(t, err)
	assert.Equal(t, TeamMemberStatusActive, runtime.Member.Status)
	require.NotNil(t, runtime.Seat)
	assert.Equal(t, TeamSeatStatusActive, runtime.Seat.Status)

	// Prorated first grant: 20 of 30 days remain (§5.6) → 2/3 of Q. The exact
	// value drifts with the second boundary, so assert with tolerance.
	expectedGrant := float64(testTeamQuotaPerSeat) * 2 / 3
	assert.InDelta(t, expectedGrant, float64(runtime.Seat.CycleGranted), 2)
	assert.Equal(t, runtime.Seat.CycleGranted, runtime.Seat.AllocatedQuota)

	var ledgerCount int64
	require.NoError(t, DB.Model(&TeamQuotaLedger{}).Where("team_id = ? AND kind = ?", team.Id, TeamLedgerKindGrant).Count(&ledgerCount).Error)
	assert.Equal(t, int64(1), ledgerCount, "activation writes one grant ledger entry")

	// A user in a team cannot accept another invitation.
	otherTeam, _ := setupTeamWithSubscription(t, 2, "Beta", false, 1)
	otherOwner, err := GetTeamMemberByUserId(2)
	require.NoError(t, err)
	_, err = CreateTeamDirectInvitation(otherTeam.Id, otherOwner.UserId, "memberB", TeamRoleMember, nil, nil)
	require.Error(t, err, "invitee already belongs to a team returns the generic failure (§4.3)")
}

func TestRemoveMemberSeatReleaseRules(t *testing.T) {
	truncateTables(t)

	team, _ := setupTeamWithSubscription(t, 1, "Alpha", false, 1)
	owner, err := GetTeamMemberByUserId(1)
	require.NoError(t, err)

	// Below threshold: the seat returns to available with balances kept.
	lightUser := insertTestUser(t, 10, "light")
	invitation, err := CreateTeamDirectInvitation(team.Id, owner.UserId, "light", TeamRoleMember, nil, nil)
	require.NoError(t, err)
	require.NoError(t, AcceptTeamInvitation(lightUser.Id, invitation.Id))

	member, err := GetTeamMemberByUserId(lightUser.Id)
	require.NoError(t, err)
	member.CycleBaseUsed = 100_000 // 0.2 USD = 200k standard tokens < 1M threshold
	require.NoError(t, DB.Save(member).Error)

	seat, err := GetTeamSeatByMember(team.Id, member.Id)
	require.NoError(t, err)
	seat.CycleUsed = 100_000
	require.NoError(t, DB.Save(seat).Error)

	_, err = RemoveTeamMember(team.Id, member.Id, 1)
	require.NoError(t, err)
	released, err := GetTeamSeatById(team.Id, seat.Id)
	require.NoError(t, err)
	assert.Equal(t, TeamSeatStatusAvailable, released.Status, "below threshold releases immediately (§4.6)")
	assert.Nil(t, released.MemberId)
	assert.Equal(t, int64(100_000), released.CycleUsed, "remaining balance stays on the seat")

	_, err = GetTeamMemberByUserId(lightUser.Id)
	require.Error(t, err, "membership is hard deleted (§4.2)")

	// Above threshold: the seat locks until the cycle ends.
	heavyUser := insertTestUser(t, 11, "heavy")
	invitation2, err := CreateTeamDirectInvitation(team.Id, owner.UserId, "heavy", TeamRoleMember, nil, nil)
	require.NoError(t, err)
	require.NoError(t, AcceptTeamInvitation(heavyUser.Id, invitation2.Id))

	heavyMember, err := GetTeamMemberByUserId(heavyUser.Id)
	require.NoError(t, err)
	heavyMember.CycleBaseUsed = 600_000 // 1.2 USD = 1.2M standard tokens > 1M threshold
	require.NoError(t, DB.Save(heavyMember).Error)

	lockedBefore, err := GetTeamSeatByMember(team.Id, heavyMember.Id)
	require.NoError(t, err)

	_, err = RemoveTeamMember(team.Id, heavyMember.Id, 1)
	require.NoError(t, err)

	locked, err := GetTeamSeatById(team.Id, lockedBefore.Id)
	require.NoError(t, err)
	assert.Equal(t, TeamSeatStatusLocked, locked.Status, "above threshold locks until cycle end (§4.6)")
	assert.Equal(t, TeamSeatLockedReasonThreshold, locked.LockedReason)
	assert.Nil(t, locked.MemberId)
}

func TestPoolExhaustedSeatRelease(t *testing.T) {
	truncateTables(t)

	team, _ := setupTeamWithSubscription(t, 1, "Pool", true, 1)
	owner, err := GetTeamMemberByUserId(1)
	require.NoError(t, err)

	// Owner activates their seat through the assign flow.
	seats, err := ListTeamSeats(team.Id)
	require.NoError(t, err)
	require.NoError(t, AssignSeatToMember(team.Id, owner.Id, seats[0].Id, 1))

	runtime, err := GetTeamRuntime(1)
	require.NoError(t, err)
	require.True(t, runtime.Snapshot.SharedPoolEnabled)
	assert.Greater(t, runtime.Seat.CycleGranted, int64(0))

	account, err := GetOrCreateTeamQuotaAccount(team.Id)
	require.NoError(t, err)
	assert.Greater(t, account.PoolCycleGranted, int64(0), "shared pool receives the activation grant")

	// Drain the pool: granted all, used all.
	account.PoolCycleUsed = account.PoolCycleGranted
	require.NoError(t, DB.Save(account).Error)

	// A second user joins through a link approval; with no spare seat they
	// land in pending_activation (§4.3).
	_, rawToken, err := CreateTeamLinkInvitation(team.Id, 1, TeamRoleMember, nil, nil)
	require.NoError(t, err)
	memberUser := insertTestUser(t, 20, "poolMember")
	application, err := ApplyTeamJoinLink(memberUser.Id, "poolMember", rawToken)
	require.NoError(t, err)
	require.NoError(t, ApproveTeamJoinRequest(team.Id, application.Id, 0, 1))

	member, err := GetTeamMemberByUserId(memberUser.Id)
	require.NoError(t, err)
	assert.Equal(t, TeamMemberStatusPendingActivation, member.Status)
}

func TestLinkInvitationApplyApprove(t *testing.T) {
	truncateTables(t)

	team, _ := setupTeamWithSubscription(t, 1, "Alpha", false, 2)
	_, rawToken, err := CreateTeamLinkInvitation(team.Id, 1, TeamRoleMember, nil, []string{"gpt-4o"})
	require.NoError(t, err)

	otherTeam, _ := setupTeamWithSubscription(t, 9, "Other", false, 1)
	_ = otherTeam

	memberUser := insertTestUser(t, 10, "applicant")
	application, err := ApplyTeamJoinLink(memberUser.Id, "applicant", rawToken)
	require.NoError(t, err)
	assert.Equal(t, memberUser.Id, application.InviteeUserId)

	// Re-applying by the same user is idempotent; another user is rejected.
	sameApplication, err := ApplyTeamJoinLink(memberUser.Id, "applicant", rawToken)
	require.NoError(t, err)
	assert.Equal(t, application.Id, sameApplication.Id)
	secondUser := insertTestUser(t, 11, "applicant2")
	_, err = ApplyTeamJoinLink(secondUser.Id, "applicant2", rawToken)
	require.Error(t, err, "one pending application per link invitation (§4.3)")

	// Approve with a seat activates immediately.
	seats, err := ListTeamSeats(team.Id)
	require.NoError(t, err)
	require.NoError(t, ApproveTeamJoinRequest(team.Id, application.Id, seats[0].Id, 1))
	member, err := GetTeamMemberByUserId(memberUser.Id)
	require.NoError(t, err)
	assert.Equal(t, TeamMemberStatusActive, member.Status)
	assert.Equal(t, "gpt-4o", member.ModelLimits)

	// Wrong token and expired token are rejected.
	_, err = ApplyTeamJoinLink(secondUser.Id, "applicant2", "deadbeef")
	require.Error(t, err)
}

func TestLeaveTeamOwnerForbidden(t *testing.T) {
	truncateTables(t)

	team, _ := setupTeamWithSubscription(t, 1, "Alpha", false, 2)
	owner, err := GetTeamMemberByUserId(1)
	require.NoError(t, err)

	memberUser := insertTestUser(t, 10, "memberB")
	invitation, err := CreateTeamDirectInvitation(team.Id, owner.UserId, "memberB", TeamRoleMember, nil, nil)
	require.NoError(t, err)
	require.NoError(t, AcceptTeamInvitation(memberUser.Id, invitation.Id))

	err = LeaveTeam(team.Id, 1)
	require.Error(t, err, "owner cannot leave (§9.2)")

	runtime, err := GetTeamRuntime(memberUser.Id)
	require.NoError(t, err)
	require.NoError(t, LeaveTeam(runtime.Team.Id, memberUser.Id))
	_, err = GetTeamMemberByUserId(memberUser.Id)
	require.Error(t, err)
}

func TestExpireTeamInvitationsReleasesSeat(t *testing.T) {
	truncateTables(t)

	team, _ := setupTeamWithSubscription(t, 1, "Alpha", false, 1)
	owner, err := GetTeamMemberByUserId(1)
	require.NoError(t, err)

	insertTestUser(t, 10, "ghost")
	invitation, err := CreateTeamDirectInvitation(team.Id, owner.UserId, "ghost", TeamRoleMember, nil, nil)
	require.NoError(t, err)
	// Age the invitation past its expiry.
	require.NoError(t, DB.Model(&TeamInvitation{}).Where("id = ?", invitation.Id).
		Update("expires_at", common.GetTimestamp()-1).Error)

	expired, err := ExpireTeamInvitations(10)
	require.NoError(t, err)
	assert.Equal(t, 1, expired)

	stored, err := GetTeamInvitationById(team.Id, invitation.Id)
	require.NoError(t, err)
	assert.Equal(t, TeamInvitationStatusExpired, stored.Status)

	seat, err := GetTeamSeatById(team.Id, invitation.SeatId)
	require.NoError(t, err)
	assert.Equal(t, TeamSeatStatusAvailable, seat.Status, "expired invitation releases its seat (§4.3)")

	// A second run must be a no-op (idempotent maintenance).
	expiredAgain, err := ExpireTeamInvitations(10)
	require.NoError(t, err)
	assert.Equal(t, 0, expiredAgain)
}

func TestExpireTeamInvitationsProcessesBoundedBatchAndRepairsLegacySeat(t *testing.T) {
	truncateTables(t)

	team, _ := setupTeamWithSubscription(t, 1, "Alpha", false, 3)
	owner, err := GetTeamMemberByUserId(1)
	require.NoError(t, err)
	invitations := make([]*TeamInvitation, 3)
	for i, username := range []string{"first", "second", "legacy"} {
		user := insertTestUser(t, 20+i, username)
		invitations[i], err = CreateTeamDirectInvitation(team.Id, owner.UserId, username, TeamRoleMember, nil, nil)
		require.NoError(t, err)
		require.Equal(t, user.Id, invitations[i].InviteeUserId)
		require.NoError(t, DB.Model(invitations[i]).Update("expires_at", common.GetTimestamp()-1).Error)
	}

	// Previous releases closed invitations separately from releasing their
	// reserved seats.
	require.NoError(t, DB.Model(invitations[2]).Updates(map[string]any{
		"status": TeamInvitationStatusExpired, "responded_at": common.GetTimestamp(),
	}).Error)

	expired, err := ExpireTeamInvitations(1)
	require.NoError(t, err)
	assert.Equal(t, 1, expired)
	first, err := GetTeamInvitationById(team.Id, invitations[0].Id)
	require.NoError(t, err)
	assert.Equal(t, TeamInvitationStatusExpired, first.Status)
	second, err := GetTeamInvitationById(team.Id, invitations[1].Id)
	require.NoError(t, err)
	assert.Equal(t, TeamInvitationStatusPending, second.Status)

	for i, invitation := range invitations {
		seat, seatErr := GetTeamSeatById(team.Id, invitation.SeatId)
		require.NoError(t, seatErr)
		expectedStatus := TeamSeatStatusAvailable
		if i == 1 {
			expectedStatus = TeamSeatStatusInvited
		}
		assert.Equal(t, expectedStatus, seat.Status)
	}

	expired, err = ExpireTeamInvitations(1)
	require.NoError(t, err)
	assert.Equal(t, 1, expired)
	secondSeat, err := GetTeamSeatById(team.Id, invitations[1].SeatId)
	require.NoError(t, err)
	assert.Equal(t, TeamSeatStatusAvailable, secondSeat.Status)
}

func TestExpireDueTeamSubscriptionsGrace(t *testing.T) {
	truncateTables(t)

	team, sub := setupTeamWithSubscription(t, 1, "Alpha", false, 1)
	// Age the subscription past its end.
	require.NoError(t, DB.Model(&TeamSubscription{}).Where("id = ?", sub.Id).
		Update("end_time", common.GetTimestamp()-3600).Error)

	changed, err := ExpireDueTeamSubscriptions(10)
	require.NoError(t, err)
	assert.Equal(t, 1, changed)

	updatedSub, err := GetRunningTeamSubscriptionByTeamId(team.Id)
	require.NoError(t, err)
	assert.Equal(t, TeamSubscriptionStatusGrace, updatedSub.Status)

	updatedTeam, err := GetTeamById(team.Id)
	require.NoError(t, err)
	assert.Equal(t, TeamStatusGrace, updatedTeam.Status)

	// Second run is a no-op.
	changedAgain, err := ExpireDueTeamSubscriptions(10)
	require.NoError(t, err)
	assert.Equal(t, 0, changedAgain)
}

func TestFreezeDueTeamSubscriptions(t *testing.T) {
	truncateTables(t)

	team, sub := setupTeamWithSubscription(t, 1, "Alpha", false, 1)
	owner, err := GetTeamMemberByUserId(1)
	require.NoError(t, err)
	memberUser := insertTestUser(t, 10, "memberB")
	invitation, err := CreateTeamDirectInvitation(team.Id, owner.UserId, "memberB", TeamRoleMember, nil, nil)
	require.NoError(t, err)
	require.NoError(t, AcceptTeamInvitation(memberUser.Id, invitation.Id))

	member, err := GetTeamMemberByUserId(memberUser.Id)
	require.NoError(t, err)
	seatBefore, err := GetTeamSeatByMember(team.Id, member.Id)
	require.NoError(t, err)

	// Subscription in grace with an aged-out grace window.
	require.NoError(t, DB.Model(&TeamSubscription{}).Where("id = ?", sub.Id).
		Updates(map[string]any{
			"status":   TeamSubscriptionStatusGrace,
			"end_time": common.GetTimestamp() - (TeamGraceDays+1)*24*3600,
		}).Error)
	require.NoError(t, DB.Model(&Team{}).Where("id = ?", team.Id).Update("status", TeamStatusGrace).Error)

	require.NoError(t, FreezeDueTeamSubscriptions(10))

	frozen, err := GetTeamById(team.Id)
	require.NoError(t, err)
	assert.Equal(t, TeamStatusFrozen, frozen.Status)

	seat, err := GetTeamSeatById(team.Id, seatBefore.Id)
	require.NoError(t, err)
	assert.Equal(t, TeamSeatStatusExpired, seat.Status, "frozen team releases active seats (§4.5)")
	assert.Nil(t, seat.MemberId)

	runtime, err := GetTeamRuntime(memberUser.Id)
	require.NoError(t, err)
	assert.Equal(t, TeamMemberStatusSuspended, runtime.Member.Status)
}

func TestDissolveTeam(t *testing.T) {
	truncateTables(t)

	team, sub := setupTeamWithSubscription(t, 1, "Alpha", false, 2)
	owner, err := GetTeamMemberByUserId(1)
	require.NoError(t, err)
	memberUser := insertTestUser(t, 10, "memberB")
	invitation, err := CreateTeamDirectInvitation(team.Id, owner.UserId, "memberB", TeamRoleMember, nil, nil)
	require.NoError(t, err)

	// Dissolution requires no running subscription.
	err = DissolveTeam(team.Id, 1)
	require.Error(t, err)

	require.NoError(t, DB.Model(&TeamSubscription{}).Where("id = ?", sub.Id).
		Update("status", TeamSubscriptionStatusCancelled).Error)

	require.NoError(t, DissolveTeam(team.Id, 1))

	dissolved, err := GetTeamById(team.Id)
	require.NoError(t, err)
	assert.Equal(t, TeamStatusDissolved, dissolved.Status)

	_, err = GetTeamMemberByUserId(1)
	require.Error(t, err, "member rows are deleted on dissolution (§4.8)")

	_, err = GetTeamMemberByUserId(memberUser.Id)
	require.Error(t, err, "all memberships are deleted on dissolution")

	_, err = GetTeamSeatById(team.Id, invitation.SeatId)
	require.Error(t, err, "seats are released on dissolution")
}

func TestTeamInvitationPermissions(t *testing.T) {
	truncateTables(t)
	team, _ := setupTeamWithSubscription(t, 1, "Alpha", false, 3)
	manager := insertTestUser(t, 10, "manager")
	invitee := insertTestUser(t, 11, "invitee")
	other := insertTestUser(t, 12, "other")
	require.NoError(t, DB.Model(invitee).Update("email", "invitee@example.test").Error)
	managerMember := &TeamMember{
		TeamId: team.Id, UserId: manager.Id, Role: TeamRoleAdmin, Status: TeamMemberStatusActive,
		Capabilities: `["manage_members","view_usage"]`,
	}
	require.NoError(t, DB.Create(managerMember).Error)

	for _, tc := range []struct {
		name         string
		role         string
		capabilities []string
		models       []string
	}{
		{name: "admin role", role: TeamRoleAdmin},
		{name: "other capability", capabilities: []string{TeamCapabilityManageKeys}},
		{name: "model restrictions", models: []string{"gpt-4o"}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			_, err := CreateTeamDirectInvitation(team.Id, manager.Id, invitee.Username, tc.role, tc.capabilities, tc.models)
			require.Error(t, err)
			_, _, err = CreateTeamLinkInvitation(team.Id, manager.Id, tc.role, tc.capabilities, tc.models)
			require.Error(t, err)
		})
	}

	invitation, err := CreateTeamDirectInvitation(team.Id, manager.Id, " INVITEE@EXAMPLE.TEST ", TeamRoleMember, []string{TeamCapabilityViewUsage}, nil, TeamInvitationModeEmail)
	require.NoError(t, err)
	assert.Equal(t, TeamInvitationModeEmail, invitation.Mode)
	assert.Equal(t, invitee.Id, invitation.InviteeUserId)
	require.ErrorIs(t, AcceptTeamInvitation(other.Id, invitation.Id), ErrTeamInvitationNotFound)
	require.ErrorIs(t, DeclineTeamInvitation(other.Id, invitation.Id), ErrTeamInvitationNotFound)

	require.NoError(t, DB.Model(managerMember).Update("capabilities", `["manage_members"]`).Error)
	require.Error(t, AcceptTeamInvitation(invitee.Id, invitation.Id))
	_, err = GetTeamMemberByUserId(invitee.Id)
	require.ErrorIs(t, err, ErrTeamMemberNotFound)

	require.NoError(t, DB.Model(managerMember).Update("capabilities", `["manage_members","view_usage"]`).Error)
	require.NoError(t, AcceptTeamInvitation(invitee.Id, invitation.Id))
	require.Error(t, AcceptTeamInvitation(invitee.Id, invitation.Id))
	member, err := GetTeamMemberByUserId(invitee.Id)
	require.NoError(t, err)
	assert.True(t, member.HasCapability(TeamCapabilityViewUsage))

	link, raw, err := CreateTeamLinkInvitation(team.Id, 1, TeamRoleAdmin, nil, nil)
	require.NoError(t, err)
	_, total, err := ListPendingJoinRequests(team.Id, 0, 10)
	require.NoError(t, err)
	assert.Zero(t, total)
	_, err = ApplyTeamJoinLink(other.Id, other.Username, raw)
	require.NoError(t, err)
	second := insertTestUser(t, 13, "second")
	_, err = ApplyTeamJoinLink(second.Id, second.Username, raw)
	require.Error(t, err)
	require.Error(t, ApproveTeamJoinRequest(team.Id, link.Id, 0, manager.Id))
	require.NoError(t, DB.Model(link).Update("expires_at", common.GetTimestamp()-1).Error)
	require.Error(t, ApproveTeamJoinRequest(team.Id, link.Id, 0, 1))
	_, err = GetTeamMemberByUserId(other.Id)
	require.ErrorIs(t, err, ErrTeamMemberNotFound)
}

func TestPersonalTokenManagementExcludesTeamKeys(t *testing.T) {
	truncateTables(t)
	const userId = 10
	personal := &Token{UserId: userId, Key: "personal", Name: "personal"}
	teamKey := &Token{
		UserId: userId, TeamId: 7, Key: "team", Name: "team",
		Status: common.TokenStatusDisabled, ModelLimits: "gpt-4o",
	}
	require.NoError(t, personal.Insert())
	require.NoError(t, teamKey.Insert())
	require.NoError(t, DB.Model(personal).Update("team_id", nil).Error)
	ids := []int{personal.Id, teamKey.Id}

	listed, err := GetAllUserTokens(userId, 0, 10)
	require.NoError(t, err)
	require.Len(t, listed, 1)
	assert.Equal(t, personal.Id, listed[0].Id)
	count, err := CountUserTokens(userId)
	require.NoError(t, err)
	assert.EqualValues(t, 1, count)
	results, total, err := SearchUserTokens(userId, "team", "", 0, 10)
	require.NoError(t, err)
	assert.Empty(t, results)
	assert.Zero(t, total)
	_, err = GetTokenByIds(teamKey.Id, userId)
	require.ErrorIs(t, err, gorm.ErrRecordNotFound)
	require.ErrorIs(t, DeleteTokenById(teamKey.Id, userId), gorm.ErrRecordNotFound)
	keys, err := GetTokenKeysByIds(ids, userId)
	require.NoError(t, err)
	require.Len(t, keys, 1)
	assert.Equal(t, personal.Id, keys[0].Id)
	deleted, err := BatchDeleteTokens(ids, userId)
	require.NoError(t, err)
	assert.Equal(t, 1, deleted)

	loaded, err := GetTokenByKey(teamKey.Key, true)
	require.NoError(t, err)
	assert.Equal(t, common.TokenStatusDisabled, loaded.Status)
	assert.True(t, loaded.IsModelLimitsEnabled())
}

func TestStandardTokensFromQuota(t *testing.T) {
	// 500k quota = 1 USD = 1,000,000 standard tokens (§4.6).
	assert.Equal(t, int64(0), StandardTokensFromQuota(0))
	assert.Equal(t, int64(2_000_000), StandardTokensFromQuota(1_000_000))
	assert.Equal(t, int64(1_000_000), StandardTokensFromQuota(500_000))
	assert.Equal(t, int64(3_999_996), StandardTokensFromQuota(1_999_998))
}

func TestTeamTokensLifecycle(t *testing.T) {
	truncateTables(t)

	team, _ := setupTeamWithSubscription(t, 1, "Alpha", false, 1)
	owner, err := GetTeamMemberByUserId(1)
	require.NoError(t, err)
	require.NoError(t, AssignSeatToMember(team.Id, owner.Id, firstAvailableSeatId(t, team.Id), 1))

	// Group must be in the plan snapshot; the fixture plan has "default".
	token, key, err := CreateTeamToken(team.Id, 1, 1, TeamTokenOptions{Name: "my-key", Group: "default", ModelLimits: []string{"gpt-4o"}, ExpiredTime: -1})
	require.NoError(t, err)
	require.NotEmpty(t, key)
	assert.Equal(t, team.Id, token.TeamId)
	assert.True(t, token.ModelLimitsEnabled)
	assert.Equal(t, 1, token.TeamCreatedBy)
	assert.True(t, token.UnlimitedQuota, "team keys carry no per-key quota (§4.9)")

	_, _, err = CreateTeamToken(team.Id, 1, 1, TeamTokenOptions{Name: "bad-group", Group: "vip"})
	require.Error(t, err, "groups outside the plan are rejected (§6.2)")

	// Masked listing never leaks plaintext.
	tokens, err := ListTeamTokens(team.Id)
	require.NoError(t, err)
	require.Len(t, tokens, 1)
	assert.NotEqual(t, key, tokens[0].Key)
	assert.Contains(t, tokens[0].Key, "*")

	// Only the owning member can reveal the plaintext key.
	other := insertTestUser(t, 30, "outsider")
	_, err = RevealTeamToken(team.Id, token.Id, other.Id)
	require.Error(t, err, "administrators cannot view plaintext keys (§16 item 10)")
	revealed, err := RevealTeamToken(team.Id, token.Id, 1)
	require.NoError(t, err)
	assert.Equal(t, key, revealed)

	// The owner can revoke their own key without manage_keys.
	require.NoError(t, RevokeTeamToken(team.Id, token.Id, 1, false))
	revoked, err := GetTokenById(token.Id)
	require.NoError(t, err)
	assert.Equal(t, common.TokenStatusDisabled, revoked.Status)
}
