package model

import (
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const testPlanPricePerSeat = 50.0

func insertTeamPlan(t *testing.T, sharedPool bool) *TeamPlan {
	t.Helper()
	plan := &TeamPlan{
		Title:             "Team Pro",
		PricePerSeat:      testPlanPricePerSeat,
		QuotaPerSeat:      testTeamQuotaPerSeat,
		SharedPoolEnabled: sharedPool,
		GroupRatios:       `{"default":1}`,
		ReleaseThreshold:  1_000_000,
		MaxKeysPerMember:  20,
	}
	require.NoError(t, plan.Insert())
	return plan
}

func insertPayer(t *testing.T, id int, username string, quota int) *User {
	t.Helper()
	user := insertTestUser(t, id, username)
	require.NoError(t, DB.Model(&User{}).Where("id = ?", id).Update("quota", quota).Error)
	user.Quota = quota
	return user
}

func TestPurchaseTeamSeatsFirstPurchase(t *testing.T) {
	truncateTables(t)

	team, err := CreateTeamWithOwner(1, "Alpha")
	require.NoError(t, err)
	plan := insertTeamPlan(t, false)
	payer := insertPayer(t, 1, "owner", 200_000_000) // 400 USD

	money, err := PurchaseTeamSeatsWithBalance(payer.Id, team.Id, plan.Id, 3)
	require.NoError(t, err)
	assert.Equal(t, 150.0, money, "first purchase charges the full monthly price")

	payerAfter, err := GetUserById(1, true)
	require.NoError(t, err)
	assert.Equal(t, 200_000_000-75_000_000, payerAfter.Quota, "150 USD = 75M quota units (500k per USD)")

	sub, err := GetRunningTeamSubscriptionByTeamId(team.Id)
	require.NoError(t, err)
	assert.Equal(t, 3, sub.SeatCount)
	assert.Equal(t, TeamSubscriptionStatusActive, sub.Status)
	assert.Greater(t, sub.EndTime, sub.StartTime)

	seats, err := ListTeamSeats(team.Id)
	require.NoError(t, err)
	require.Len(t, seats, 3)

	// The owner activates with the first seat and receives full Q (§5.7).
	ownerRuntime, err := GetTeamRuntime(1)
	require.NoError(t, err)
	require.NotNil(t, ownerRuntime.Seat)
	assert.Equal(t, TeamSeatStatusActive, ownerRuntime.Seat.Status)
	assert.Equal(t, testTeamQuotaPerSeat, ownerRuntime.Seat.CycleGranted)

	availableCount := 0
	for _, seat := range seats {
		if seat.Status == TeamSeatStatusAvailable {
			availableCount++
			assert.Equal(t, testPlanPricePerSeat, seat.PaidPrice)
			assert.Equal(t, payer.Id, seat.PayerId)
		}
	}
	assert.Equal(t, 2, availableCount)

	var orderCount int64
	require.NoError(t, DB.Model(&TeamOrder{}).Where("team_id = ? AND kind = ?", team.Id, TeamOrderKindSeat).Count(&orderCount).Error)
	assert.Equal(t, int64(1), orderCount)
}

func TestPurchaseTeamSeatsProratedMidCycle(t *testing.T) {
	truncateTables(t)

	team, err := CreateTeamWithOwner(1, "Alpha")
	require.NoError(t, err)
	plan := insertTeamPlan(t, false)
	insertPayer(t, 1, "owner", 400_000_000)

	_, err = PurchaseTeamSeatsWithBalance(1, team.Id, plan.Id, 1)
	require.NoError(t, err)

	sub, err := GetRunningTeamSubscriptionByTeamId(team.Id)
	require.NoError(t, err)

	// Move now into the middle of the cycle: half of it remains.
	halfway := sub.CycleStart + (sub.CycleEnd-sub.CycleStart)/2
	shift := halfway - common.GetTimestamp()
	require.Greater(t, shift, int64(0))
	require.NoError(t, DB.Model(&TeamSubscription{}).Where("id = ?", sub.Id).
		Updates(map[string]any{
			"cycle_start": sub.CycleStart - shift,
			"cycle_end":   sub.CycleEnd - shift,
			"start_time":  sub.StartTime - shift,
			"end_time":    sub.EndTime - shift,
		}).Error)

	money, err := PurchaseTeamSeatsWithBalance(1, team.Id, plan.Id, 1)
	require.NoError(t, err)
	assert.InDelta(t, 25.0, money, 0.05, "half the cycle remains → half the price (§5.6)")
}

func TestRenewTeamSubscriptionRefundsUnactivatedSeats(t *testing.T) {
	truncateTables(t)

	team, err := CreateTeamWithOwner(1, "Alpha")
	require.NoError(t, err)
	plan := insertTeamPlan(t, false)
	insertPayer(t, 1, "owner", 400_000_000)

	_, err = PurchaseTeamSeatsWithBalance(1, team.Id, plan.Id, 3)
	require.NoError(t, err)

	// Renewal charges only the active (owner) seat; the two unactivated seats
	// refund to the original payer (§4.7, §5.7 day 30).
	money, err := RenewTeamSubscription(1, team.Id)
	require.NoError(t, err)
	assert.Equal(t, 50.0, money)

	payerAfter, err := GetUserById(1, true)
	require.NoError(t, err)
	// 800 - 150 (purchase) - 50 (renewal) + 100 (two seat refunds) = 700 USD.
	assert.Equal(t, 350_000_000, payerAfter.Quota)

	var refundOrders int64
	require.NoError(t, DB.Model(&TeamOrder{}).Where("team_id = ? AND kind = ?", team.Id, TeamOrderKindRefund).Count(&refundOrders).Error)
	assert.Equal(t, int64(2), refundOrders)

	seats, err := ListTeamSeats(team.Id)
	require.NoError(t, err)
	statusCount := map[string]int{}
	for _, seat := range seats {
		statusCount[seat.Status]++
	}
	assert.Equal(t, 2, statusCount[TeamSeatStatusRefunded])
	assert.Equal(t, 1, statusCount[TeamSeatStatusActive])

	sub, err := GetRunningTeamSubscriptionByTeamId(team.Id)
	require.NoError(t, err)
	assert.Equal(t, 1, sub.SeatCount, "renewal only renews active seats")
}

func TestRenewalAdvanceLimitedToOneCycle(t *testing.T) {
	truncateTables(t)

	team, err := CreateTeamWithOwner(1, "Alpha")
	require.NoError(t, err)
	plan := insertTeamPlan(t, false)
	insertPayer(t, 1, "owner", 400_000_000)

	_, err = PurchaseTeamSeatsWithBalance(1, team.Id, plan.Id, 1)
	require.NoError(t, err)

	// First renewal is allowed (within one cycle ahead).
	_, err = RenewTeamSubscription(1, team.Id)
	require.NoError(t, err)

	// The subscription is now nearly two cycles out; a second immediate
	// renewal exceeds the one-cycle-ahead limit (§16 item 9).
	_, err = RenewTeamSubscription(1, team.Id)
	require.Error(t, err)
}

func TestGraceRenewalRestartsCycle(t *testing.T) {
	truncateTables(t)

	team, err := CreateTeamWithOwner(1, "Alpha")
	require.NoError(t, err)
	plan := insertTeamPlan(t, false)
	insertPayer(t, 1, "owner", 400_000_000)

	_, err = PurchaseTeamSeatsWithBalance(1, team.Id, plan.Id, 2)
	require.NoError(t, err)

	sub, err := GetRunningTeamSubscriptionByTeamId(team.Id)
	require.NoError(t, err)
	// Expire the subscription into grace.
	require.NoError(t, DB.Model(&TeamSubscription{}).Where("id = ?", sub.Id).
		Updates(map[string]any{
			"status":   TeamSubscriptionStatusGrace,
			"end_time": common.GetTimestamp() - 3600,
		}).Error)
	require.NoError(t, DB.Model(&Team{}).Where("id = ?", team.Id).Update("status", TeamStatusGrace).Error)

	// Consume part of the owner's grant before renewal.
	ownerRuntime, err := GetTeamRuntime(1)
	require.NoError(t, err)
	ownerRuntime.Seat.CycleUsed = testTeamQuotaPerSeat / 2
	require.NoError(t, DB.Save(ownerRuntime.Seat).Error)

	money, err := RenewTeamSubscription(1, team.Id)
	require.NoError(t, err)
	assert.Equal(t, 0.0, money, "grace renewal charges no seat fees (§4.5)")

	teamAfter, err := GetTeamById(team.Id)
	require.NoError(t, err)
	assert.Equal(t, TeamStatusActive, teamAfter.Status)

	subAfter, err := GetRunningTeamSubscriptionByTeamId(team.Id)
	require.NoError(t, err)
	assert.Equal(t, TeamSubscriptionStatusActive, subAfter.Status)

	seat, err := GetTeamSeatByMember(team.Id, ownerRuntime.Member.Id)
	require.NoError(t, err)
	assert.Equal(t, testTeamQuotaPerSeat, seat.CycleGranted, "new cycle restores full Q")
	assert.Equal(t, int64(0), seat.CycleUsed)
}

func TestPurchaseQuotaPackModes(t *testing.T) {
	truncateTables(t)

	// Independent mode: pack credits a seat.
	team, err := CreateTeamWithOwner(1, "Alpha")
	require.NoError(t, err)
	plan := insertTeamPlan(t, false)
	insertPayer(t, 1, "owner", 400_000_000)
	_, err = PurchaseTeamSeatsWithBalance(1, team.Id, plan.Id, 1)
	require.NoError(t, err)

	pack := &TeamQuotaPack{Name: "Boost", Price: 10, Quota: 5_000_000}
	require.NoError(t, pack.Insert())

	ownerRuntime, err := GetTeamRuntime(1)
	require.NoError(t, err)
	require.NoError(t, PurchaseTeamQuotaPackWithBalance(1, team.Id, pack.Id, ownerRuntime.Seat.Id))

	seat, err := GetTeamSeatById(team.Id, ownerRuntime.Seat.Id)
	require.NoError(t, err)
	assert.Equal(t, int64(5_000_000), seat.AddonBalance)

	// Pool mode: pack credits the pool and rejects a seat target.
	truncateTables(t)
	poolTeam, err := CreateTeamWithOwner(2, "Pool")
	require.NoError(t, err)
	poolPlan := insertTeamPlan(t, true)
	insertPayer(t, 2, "poolOwner", 400_000_000)
	_, err = PurchaseTeamSeatsWithBalance(2, poolTeam.Id, poolPlan.Id, 1)
	require.NoError(t, err)

	err = PurchaseTeamQuotaPackWithBalance(2, poolTeam.Id, pack.Id, 0)
	require.NoError(t, err)
	account, err := GetOrCreateTeamQuotaAccount(poolTeam.Id)
	require.NoError(t, err)
	assert.Equal(t, int64(5_000_000), account.PoolAddonBalance)

	err = PurchaseTeamQuotaPackWithBalance(2, poolTeam.Id, pack.Id, 1)
	require.Error(t, err, "shared pool packs cannot target a seat")
}

func TestTeamSeatUnitPrice(t *testing.T) {
	now := int64(1_000_000)
	total := int64(30 * 24 * 3600)
	start := now - total/2
	end := now + total/2

	assert.Equal(t, 50.0, teamSeatUnitPrice(50, start, end, now, true), "first purchase always full price")
	assert.InDelta(t, 25.0, teamSeatUnitPrice(50, start, end, now, false), 0.01, "mid-cycle purchase with half remaining")
	assert.Equal(t, 0.0, teamSeatUnitPrice(50, start, end, end+1, false), "expired cycle charges nothing")
}

// The team purchase flows are bill-first: creating the order quotes the price
// and charges/grants nothing; paying charges the quoted amount and fulfills it
// exactly once.
func TestCreateTeamOrderSeatBillFlow(t *testing.T) {
	truncateTables(t)

	team, err := CreateTeamWithOwner(1, "Alpha")
	require.NoError(t, err)
	plan := insertTeamPlan(t, false)
	payer := insertPayer(t, 1, "owner", 200_000_000)

	order, err := CreateTeamOrder(payer.Id, TeamOrderKindSeat, team.Id, plan.Id, 3, 0, 0)
	require.NoError(t, err)
	assert.Equal(t, TeamOrderStatusPending, order.Status)
	assert.Equal(t, 150.0, order.Money, "first purchase quotes the full monthly price")
	assert.NotEmpty(t, order.TradeNo)

	payerAfter, err := GetUserById(1, true)
	require.NoError(t, err)
	assert.Equal(t, 200_000_000, payerAfter.Quota, "creating the bill charges nothing")
	_, err = GetRunningTeamSubscriptionByTeamId(team.Id)
	require.ErrorIs(t, err, ErrTeamSubscriptionNotFound, "creating the bill starts no subscription")
	seats, err := ListTeamSeats(team.Id)
	require.NoError(t, err)
	assert.Empty(t, seats, "creating the bill books no seats")

	require.NoError(t, PayTeamOrderWithBalance(payer.Id, order.TradeNo))

	paid, err := GetTeamOrderByTradeNo(order.TradeNo)
	require.NoError(t, err)
	assert.Equal(t, TeamOrderStatusSuccess, paid.Status)
	assert.Equal(t, 150.0, paid.Money, "the order keeps its quoted amount")

	payerAfter, err = GetUserById(1, true)
	require.NoError(t, err)
	assert.Equal(t, 200_000_000-75_000_000, payerAfter.Quota, "the quoted 150 USD = 75M quota was charged")

	sub, err := GetRunningTeamSubscriptionByTeamId(team.Id)
	require.NoError(t, err)
	assert.Equal(t, 3, sub.SeatCount)
	seats, err = ListTeamSeats(team.Id)
	require.NoError(t, err)
	require.Len(t, seats, 3)
	for _, seat := range seats {
		assert.Equal(t, 50.0, seat.PaidPrice, "seats are booked at the quoted unit price")
	}

	err = PayTeamOrderWithBalance(payer.Id, order.TradeNo)
	require.ErrorIs(t, err, ErrBillNotPayable, "a second payment must fail")
	payerAfter, err = GetUserById(1, true)
	require.NoError(t, err)
	assert.Equal(t, 200_000_000-75_000_000, payerAfter.Quota, "a failed second payment charges nothing")
}

func TestCreateTeamOrderRenewalBillFlow(t *testing.T) {
	truncateTables(t)

	team, err := CreateTeamWithOwner(1, "Alpha")
	require.NoError(t, err)
	plan := insertTeamPlan(t, false)
	payer := insertPayer(t, 1, "owner", 200_000_000)
	_, err = PurchaseTeamSeatsWithBalance(payer.Id, team.Id, plan.Id, 2)
	require.NoError(t, err)
	subBefore, err := GetRunningTeamSubscriptionByTeamId(team.Id)
	require.NoError(t, err)
	quotaAfterPurchase := 200_000_000 - 50_000_000

	order, err := CreateTeamOrder(payer.Id, TeamOrderKindRenewal, team.Id, 0, 0, 0, 0)
	require.NoError(t, err)
	assert.Equal(t, TeamOrderStatusPending, order.Status)
	assert.Equal(t, 50.0, order.Money, "only the active owner seat is renewed")
	assert.Equal(t, 1, order.Seats)

	payerAfter, err := GetUserById(1, true)
	require.NoError(t, err)
	assert.Equal(t, quotaAfterPurchase, payerAfter.Quota, "creating the bill charges nothing")
	subUnchanged, err := GetRunningTeamSubscriptionByTeamId(team.Id)
	require.NoError(t, err)
	assert.Equal(t, subBefore.EndTime, subUnchanged.EndTime, "creating the bill does not renew")

	require.NoError(t, PayTeamOrderWithBalance(payer.Id, order.TradeNo))

	subAfter, err := GetRunningTeamSubscriptionByTeamId(team.Id)
	require.NoError(t, err)
	assert.Equal(t, subBefore.EndTime+(subBefore.CycleEnd-subBefore.CycleStart), subAfter.EndTime, "payment extends the cycle")
	assert.Equal(t, 1, subAfter.SeatCount)

	paid, err := GetTeamOrderByTradeNo(order.TradeNo)
	require.NoError(t, err)
	assert.Equal(t, TeamOrderStatusSuccess, paid.Status)

	// The pending bill is completed in place; no duplicate renewal order.
	var renewalOrders int64
	require.NoError(t, DB.Model(&TeamOrder{}).
		Where("team_id = ? AND kind = ? AND status = ?", team.Id, TeamOrderKindRenewal, TeamOrderStatusSuccess).
		Count(&renewalOrders).Error)
	assert.Equal(t, int64(1), renewalOrders)

	// 200 - 50 (2 seats) - 25 (renewal) + 25 (one unactivated seat refunded
	// at payment time, §4.7) = 150 USD.
	payerAfter, err = GetUserById(1, true)
	require.NoError(t, err)
	assert.Equal(t, 150_000_000, payerAfter.Quota)
}

func TestCreateTeamOrderAddonBillFlow(t *testing.T) {
	truncateTables(t)

	team, err := CreateTeamWithOwner(1, "Alpha")
	require.NoError(t, err)
	plan := insertTeamPlan(t, false)
	payer := insertPayer(t, 1, "owner", 200_000_000)
	_, err = PurchaseTeamSeatsWithBalance(payer.Id, team.Id, plan.Id, 1)
	require.NoError(t, err)
	ownerRuntime, err := GetTeamRuntime(1)
	require.NoError(t, err)

	pack := &TeamQuotaPack{Name: "Boost", Price: 10, Quota: 5_000_000}
	require.NoError(t, pack.Insert())

	order, err := CreateTeamOrder(payer.Id, TeamOrderKindAddon, team.Id, 0, 0, pack.Id, ownerRuntime.Seat.Id)
	require.NoError(t, err)
	assert.Equal(t, TeamOrderStatusPending, order.Status)
	assert.Equal(t, 10.0, order.Money)

	seatBefore, err := GetTeamSeatById(team.Id, ownerRuntime.Seat.Id)
	require.NoError(t, err)
	assert.Equal(t, int64(0), seatBefore.AddonBalance, "creating the bill credits no add-on quota")
	payerAfter, err := GetUserById(1, true)
	require.NoError(t, err)
	assert.Equal(t, 200_000_000-25_000_000, payerAfter.Quota, "creating the bill charges nothing")

	require.NoError(t, PayTeamOrderWithBalance(payer.Id, order.TradeNo))

	paid, err := GetTeamOrderByTradeNo(order.TradeNo)
	require.NoError(t, err)
	assert.Equal(t, TeamOrderStatusSuccess, paid.Status)
	seatAfter, err := GetTeamSeatById(team.Id, ownerRuntime.Seat.Id)
	require.NoError(t, err)
	assert.Equal(t, int64(5_000_000), seatAfter.AddonBalance)
	payerAfter, err = GetUserById(1, true)
	require.NoError(t, err)
	assert.Equal(t, 200_000_000-25_000_000-5_000_000, payerAfter.Quota, "the quoted 10 USD = 5M quota was charged")
}

func TestPayTeamOrderInsufficientBalance(t *testing.T) {
	truncateTables(t)

	team, err := CreateTeamWithOwner(1, "Alpha")
	require.NoError(t, err)
	plan := insertTeamPlan(t, false)
	insertPayer(t, 1, "owner", 1_000)

	order, err := CreateTeamOrder(1, TeamOrderKindSeat, team.Id, plan.Id, 1, 0, 0)
	require.NoError(t, err)

	err = PayTeamOrderWithBalance(1, order.TradeNo)
	require.Error(t, err)
	assert.Contains(t, err.Error(), "Insufficient balance")

	pending, err := GetTeamOrderByTradeNo(order.TradeNo)
	require.NoError(t, err)
	assert.Equal(t, TeamOrderStatusPending, pending.Status, "an unpaid bill stays pending")

	payerAfter, err := GetUserById(1, true)
	require.NoError(t, err)
	assert.Equal(t, 1_000, payerAfter.Quota, "a failed payment charges nothing")
	_, err = GetRunningTeamSubscriptionByTeamId(team.Id)
	require.ErrorIs(t, err, ErrTeamSubscriptionNotFound)

	// Another user cannot pay a bill that is not theirs.
	err = PayTeamOrderWithBalance(2, order.TradeNo)
	require.ErrorIs(t, err, ErrBillNotFound)
}

func TestCreateTeamOrderRejectsInvalidQuote(t *testing.T) {
	truncateTables(t)

	team, err := CreateTeamWithOwner(1, "Alpha")
	require.NoError(t, err)
	plan := insertTeamPlan(t, false)
	plan.MinSeats = 2
	require.NoError(t, plan.Update())
	insertPayer(t, 1, "owner", 200_000_000)

	_, err = CreateTeamOrder(1, TeamOrderKindSeat, team.Id, plan.Id, 1, 0, 0)
	require.Error(t, err, "a seat order below the plan minimum is rejected")
	_, err = CreateTeamOrder(1, TeamOrderKindRenewal, team.Id, 0, 0, 0, 0)
	require.Error(t, err, "a renewal without a subscription is rejected")
	_, err = CreateTeamOrder(1, "unknown", team.Id, 0, 0, 0, 0)
	require.Error(t, err, "an unknown order kind is rejected")

	var orderCount int64
	require.NoError(t, DB.Model(&TeamOrder{}).Count(&orderCount).Error)
	assert.Zero(t, orderCount, "a rejected quote creates no order")
}

func TestRefundUnactivatedTeamSeatsIdempotent(t *testing.T) {
	truncateTables(t)

	team, err := CreateTeamWithOwner(1, "Alpha")
	require.NoError(t, err)
	plan := insertTeamPlan(t, false)
	insertPayer(t, 1, "owner", 400_000_000)
	_, err = PurchaseTeamSeatsWithBalance(1, team.Id, plan.Id, 3)
	require.NoError(t, err)

	// Freeze the team (grace over) and refund its available seats.
	require.NoError(t, DB.Model(&Team{}).Where("id = ?", team.Id).Update("status", TeamStatusFrozen).Error)

	refunded, err := RefundUnactivatedTeamSeats(10)
	require.NoError(t, err)
	assert.Equal(t, 2, refunded)

	payerAfter, err := GetUserById(1, true)
	require.NoError(t, err)
	assert.Equal(t, 400_000_000-75_000_000+50_000_000, payerAfter.Quota)

	// Second run must not double-refund (one refund per seat per cycle, §11.3).
	refundedAgain, err := RefundUnactivatedTeamSeats(10)
	require.NoError(t, err)
	assert.Equal(t, 0, refundedAgain)
}
