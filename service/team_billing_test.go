package service

import (
	"net/http/httptest"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/relaykit/types"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// seedTeamBillingFixture builds a team with one active member seat carrying
// the given base grant and add-on balance, plus the user, token and a frozen
// independent-mode plan snapshot.
func seedTeamBillingFixture(t *testing.T, userId int, userQuota int, baseGrant int64, addonBalance int64) (*model.Team, *model.TeamMember, *model.TeamSeat) {
	t.Helper()
	truncate(t)
	seedUser(t, userId, userQuota)

	team := &model.Team{Name: "Billing Team", OwnerId: userId, Status: model.TeamStatusActive}
	require.NoError(t, model.DB.Create(team).Error)
	member := &model.TeamMember{TeamId: team.Id, UserId: userId, Role: model.TeamRoleOwner, Status: model.TeamMemberStatusActive}
	require.NoError(t, model.DB.Create(member).Error)

	snapshot := &model.TeamBenefitsSnapshot{
		PlanId:            7,
		PlanTitle:         "Billing Plan",
		PricePerSeat:      50,
		QuotaPerSeat:      baseGrant,
		SharedPoolEnabled: false,
		GroupRatios:       map[string]float64{"default": 0.5},
		MaxKeysPerMember:  20,
	}
	snapshotJson, err := snapshot.Marshal()
	require.NoError(t, err)

	now := common.GetTimestamp()
	sub := &model.TeamSubscription{
		TeamId: team.Id, PlanId: snapshot.PlanId, Status: model.TeamSubscriptionStatusActive,
		SeatCount: 1, StartTime: now, EndTime: now + 30*24*3600,
		CycleStart: now, CycleEnd: now + 30*24*3600,
		BenefitsSnapshot: snapshotJson,
	}
	require.NoError(t, model.DB.Create(sub).Error)
	seat := &model.TeamSeat{
		TeamId: team.Id, SubscriptionId: sub.Id, SeatIndex: 1,
		Status: model.TeamSeatStatusActive, MemberId: &member.Id,
		CycleGranted: baseGrant, AllocatedQuota: baseGrant, AddonBalance: addonBalance,
		StartTime: now, EndTime: sub.EndTime,
	}
	require.NoError(t, model.DB.Create(seat).Error)
	return team, member, seat
}

func newTeamRelayInfo(t *testing.T, requestId string, userId int, team *model.Team, member *model.TeamMember, seat *model.TeamSeat) (*gin.Context, *relaycommon.RelayInfo) {
	t.Helper()
	gin.SetMode(gin.TestMode)
	c, _ := gin.CreateTestContext(httptest.NewRecorder())
	c.Request = httptest.NewRequest("POST", "/v1/chat/completions", nil)

	info := &relaycommon.RelayInfo{
		RequestId:      requestId,
		UserId:         userId,
		TokenId:        1,
		TokenKey:       "sk-team-test",
		TokenUnlimited: true,
		TeamId:         team.Id,
		TeamMemberId:   member.Id,
		TeamSeatId:     seat.Id,
	}
	return c, info
}

func TestTeamBillingSessionSkipsPersonalWallet(t *testing.T) {
	team, member, seat := seedTeamBillingFixture(t, 42, 0, 10_000_000, 2_000_000)
	c, info := newTeamRelayInfo(t, "team-req-1", 42, team, member, seat)

	session, apiErr := NewBillingSession(c, info, 3_000_000)
	require.Nil(t, apiErr)
	require.NotNil(t, session)

	// The personal wallet stays at zero: the team buckets fund the request.
	user, err := model.GetUserById(42, true)
	require.NoError(t, err)
	assert.Equal(t, 0, user.Quota)

	record, err := model.GetTeamUsageRecordByRequestId("team-req-1")
	require.NoError(t, err)
	assert.Equal(t, int64(3_000_000), record.Quota)
	assert.Equal(t, int64(3_000_000), record.BaseQuota, "base bucket is charged first")
	assert.Equal(t, int64(0), record.AddonQuota)

	seatAfter, err := model.GetTeamSeatById(team.Id, seat.Id)
	require.NoError(t, err)
	assert.Equal(t, int64(3_000_000), seatAfter.CycleUsed)

	// Settlement with the real usage refunds the overcharge.
	require.NoError(t, session.Settle(1_200_000))
	seatAfter, err = model.GetTeamSeatById(team.Id, seat.Id)
	require.NoError(t, err)
	assert.Equal(t, int64(1_200_000), seatAfter.CycleUsed)

	record, err = model.GetTeamUsageRecordByRequestId("team-req-1")
	require.NoError(t, err)
	assert.Equal(t, int64(1_200_000), record.Quota)
	assert.Equal(t, model.TeamUsageStatusConsumed, record.Status)
}

func TestTeamBillingSessionInsufficientQuota(t *testing.T) {
	team, member, seat := seedTeamBillingFixture(t, 43, 0, 1_000, 0)
	c, info := newTeamRelayInfo(t, "team-req-2", 43, team, member, seat)

	session, apiErr := NewBillingSession(c, info, 5_000)
	require.Nil(t, session)
	require.NotNil(t, apiErr)
	assert.Equal(t, types.ErrorCodeInsufficientUserQuota, apiErr.GetErrorCode())

	// Nothing was charged on the rejection path.
	seatAfter, err := model.GetTeamSeatById(team.Id, seat.Id)
	require.NoError(t, err)
	assert.Equal(t, int64(0), seatAfter.CycleUsed)
}

func TestTeamBillingSessionRefundOnFailure(t *testing.T) {
	team, member, seat := seedTeamBillingFixture(t, 44, 0, 5_000_000, 0)
	c, info := newTeamRelayInfo(t, "team-req-3", 44, team, member, seat)

	session, apiErr := NewBillingSession(c, info, 2_000_000)
	require.Nil(t, apiErr)

	session.Refund(c)

	// Refund runs asynchronously on the gopool; wait for the reversal.
	require.Eventually(t, func() bool {
		record, err := model.GetTeamUsageRecordByRequestId("team-req-3")
		return err == nil && record.Status == model.TeamUsageStatusRefunded
	}, 2*time.Second, 20*time.Millisecond, "refund marks the usage record refunded")

	seatAfter, err := model.GetTeamSeatById(team.Id, seat.Id)
	require.NoError(t, err)
	assert.Equal(t, int64(0), seatAfter.CycleUsed, "refund reverses the pre-consume")
}

func TestTeamBillingAddonSplit(t *testing.T) {
	team, member, seat := seedTeamBillingFixture(t, 45, 0, 2_000_000, 1_000_000)
	c, info := newTeamRelayInfo(t, "team-req-4", 45, team, member, seat)

	_, apiErr := NewBillingSession(c, info, 2_500_000)
	require.Nil(t, apiErr)

	record, err := model.GetTeamUsageRecordByRequestId("team-req-4")
	require.NoError(t, err)
	assert.Equal(t, int64(2_000_000), record.BaseQuota)
	assert.Equal(t, int64(500_000), record.AddonQuota, "the overflow bills from the add-on bucket")

	seatAfter, err := model.GetTeamSeatById(team.Id, seat.Id)
	require.NoError(t, err)
	assert.Equal(t, int64(500_000), seatAfter.AddonBalance)
}
