package model

import (
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func insertTeam(t *testing.T, ownerId int, name string) *Team {
	t.Helper()
	team := &Team{Name: name, OwnerId: ownerId, Status: TeamStatusActive}
	require.NoError(t, InsertTeam(team))
	return team
}

func TestTeamUniqueOwnerConstraint(t *testing.T) {
	truncateTables(t)

	team := insertTeam(t, 1, "Alpha")
	require.NotZero(t, team.Id)

	dup := &Team{Name: "Beta", OwnerId: 1}
	err := InsertTeam(dup)
	require.Error(t, err)
	assert.Equal(t, ErrTeamAlreadyExists, err)

	// A different owner may create a team with the same name: names are not
	// globally unique (§16 item 8).
	other := insertTeam(t, 2, "Alpha")
	require.NotZero(t, other.Id)
}

func TestTeamMemberUniqueUserConstraint(t *testing.T) {
	truncateTables(t)

	team := insertTeam(t, 1, "Alpha")
	member := &TeamMember{TeamId: team.Id, UserId: 10, Role: TeamRoleOwner, Status: TeamMemberStatusActive}
	require.NoError(t, DB.Create(member).Error)

	dup := &TeamMember{TeamId: team.Id, UserId: 10, Role: TeamRoleMember, Status: TeamMemberStatusActive}
	err := DB.Create(dup).Error
	require.Error(t, err, "a user can join at most one team (§7.3)")
	assert.True(t, isDuplicateKeyError(err))
}

func TestTeamSeatMemberUniqueAllowsNulls(t *testing.T) {
	truncateTables(t)

	team := insertTeam(t, 1, "Alpha")
	sub := &TeamSubscription{TeamId: team.Id, PlanId: 1, Status: TeamSubscriptionStatusActive}
	require.NoError(t, DB.Create(sub).Error)

	member := &TeamMember{TeamId: team.Id, UserId: 10, Role: TeamRoleMember, Status: TeamMemberStatusActive}
	require.NoError(t, DB.Create(member).Error)

	seatA := &TeamSeat{TeamId: team.Id, SubscriptionId: sub.Id, SeatIndex: 1, Status: TeamSeatStatusAvailable}
	require.NoError(t, DB.Create(seatA).Error)
	seatB := &TeamSeat{TeamId: team.Id, SubscriptionId: sub.Id, SeatIndex: 2, Status: TeamSeatStatusAvailable}
	require.NoError(t, DB.Create(seatB).Error, "unassigned seats carry NULL member_id and must not collide")

	seatA.MemberId = &member.Id
	require.NoError(t, DB.Save(seatA).Error)

	seatB.MemberId = &member.Id
	err := DB.Save(seatB).Error
	require.Error(t, err, "one seat per member (§7.3)")
	assert.True(t, isDuplicateKeyError(err))
}

func TestTeamOrderUniqueTradeNo(t *testing.T) {
	truncateTables(t)

	order := &TeamOrder{Kind: TeamOrderKindSeat, TeamId: 1, TradeNo: "T1", Status: TeamOrderStatusPending, PayerId: 1}
	require.NoError(t, DB.Create(order).Error)

	dup := &TeamOrder{Kind: TeamOrderKindSeat, TeamId: 1, TradeNo: "T1", Status: TeamOrderStatusPending, PayerId: 1}
	err := DB.Create(dup).Error
	require.Error(t, err)
	assert.True(t, isDuplicateKeyError(err))
}

func TestTeamPlanModelAllowed(t *testing.T) {
	plan := &TeamPlan{AllowedModels: `["gpt-4o", "claude-*"]`}

	assert.True(t, plan.ModelAllowed("gpt-4o"), "exact match")
	assert.True(t, plan.ModelAllowed("claude-3-5-sonnet"), "trailing * prefix match")
	assert.False(t, plan.ModelAllowed("gemini-pro"))
	assert.True(t, (&TeamPlan{}).ModelAllowed("any-model"), "empty whitelist allows everything")
}

func TestTeamPlanGroupRatioAccessors(t *testing.T) {
	plan := &TeamPlan{GroupRatios: `{"default":1,"vip":0.8}`, ModelRatios: `{"gpt-4o":1.2}`}
	groupRatios, err := plan.GetGroupRatios()
	require.NoError(t, err)
	assert.Equal(t, map[string]float64{"default": 1, "vip": 0.8}, groupRatios)
	assert.True(t, plan.HasGroup("vip"))
	assert.False(t, plan.HasGroup("missing"))

	modelRatios, err := plan.GetModelRatios()
	require.NoError(t, err)
	assert.Equal(t, map[string]float64{"gpt-4o": 1.2}, modelRatios)

	bad := &TeamPlan{GroupRatios: `{invalid`}
	_, err = bad.GetGroupRatios()
	require.Error(t, err)
	require.Error(t, bad.Validate())
}

func TestTeamBenefitsSnapshotRoundTrip(t *testing.T) {
	plan := &TeamPlan{
		Id:                3,
		Title:             "Pro",
		PricePerSeat:      50,
		QuotaPerSeat:      25_000_000,
		SharedPoolEnabled: true,
		GroupRatios:       `{"default":1}`,
		AllowedModels:     `["gpt-4o"]`,
		ReleaseThreshold:  1_000_000,
		MaxKeysPerMember:  20,
	}
	snapshot, err := NewTeamBenefitsSnapshot(plan)
	require.NoError(t, err)
	assert.Equal(t, plan.Id, snapshot.PlanId)
	assert.True(t, snapshot.SharedPoolEnabled)

	encoded, err := snapshot.Marshal()
	require.NoError(t, err)

	parsed, err := ParseTeamBenefitsSnapshot(encoded)
	require.NoError(t, err)
	assert.Equal(t, snapshot, parsed)
}

func TestTeamCapabilityChecks(t *testing.T) {
	owner := &TeamMember{Role: TeamRoleOwner}
	assert.True(t, owner.HasCapability(TeamCapabilityManageBilling), "owner always holds every capability (§3.2)")

	admin := &TeamMember{Role: TeamRoleAdmin, Capabilities: `["manage_members","view_usage"]`}
	assert.True(t, admin.HasCapability(TeamCapabilityManageMembers))
	assert.True(t, admin.HasCapability(TeamCapabilityViewUsage))
	assert.False(t, admin.HasCapability(TeamCapabilityManageBilling))
	assert.False(t, admin.HasCapability(""), "empty capability never matches")

	member := &TeamMember{Role: TeamRoleMember, Capabilities: ""}
	assert.False(t, member.HasCapability(TeamCapabilityManageKeys))
}

func TestInvitationTokenHashing(t *testing.T) {
	raw, hash, err := GenerateTeamInvitationToken()
	require.NoError(t, err)
	require.Len(t, raw, 64, "32 random bytes hex encoded")
	require.Len(t, hash, 64, "sha-256 hex")
	assert.NotEqual(t, raw, hash)
	assert.NotEqual(t, raw, HashTeamInvitationToken(raw), "only the hash is stored (§12)")
	assert.True(t, VerifyTeamInvitationToken(raw, hash))
	assert.False(t, VerifyTeamInvitationToken(raw+"x", hash))
	assert.False(t, VerifyTeamInvitationToken("", hash))
}

func TestTeamQuotaAccountGetOrCreate(t *testing.T) {
	truncateTables(t)

	account, err := GetOrCreateTeamQuotaAccount(7)
	require.NoError(t, err)
	require.NotZero(t, account.Id)

	again, err := GetOrCreateTeamQuotaAccount(7)
	require.NoError(t, err)
	assert.Equal(t, account.Id, again.Id, "must not create a second account for one team")

	_, err = GetTeamQuotaAccountForUpdate(nil, 7)
	require.NoError(t, err)
}

func TestTokenTeamColumnsPersist(t *testing.T) {
	truncateTables(t)

	token := &Token{
		UserId: 5, Key: "sk-team-token-1", Status: common.TokenStatusEnabled,
		UnlimitedQuota: true, Group: "default",
		TeamId: 3, TeamCreatedBy: 5,
	}
	require.NoError(t, token.Insert())

	loaded, err := GetTokenByKey("sk-team-token-1", true)
	require.NoError(t, err)
	assert.Equal(t, 3, loaded.TeamId)
	assert.Equal(t, 5, loaded.TeamCreatedBy)

	// Token.Update writes a fixed Select list; team columns must survive it.
	loaded.Name = "renamed"
	require.NoError(t, loaded.Update())

	reread, err := GetTokenByKey("sk-team-token-1", true)
	require.NoError(t, err)
	assert.Equal(t, 3, reread.TeamId, "team columns must be in the Update Select list")
	assert.Equal(t, 5, reread.TeamCreatedBy)
}
