package model

import (
	"fmt"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/driver/mysql"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
	"gorm.io/gorm/schema"
)

// withBillTestDatabase runs one bill test against SQLite and, when
// TEST_MYSQL_DSN / TEST_POSTGRES_DSN are configured, the same test against the
// real external databases.
func withBillTestDatabase(t *testing.T, run func(t *testing.T)) {
	t.Helper()
	previousDB, previousLogDB := DB, LOG_DB
	previousMainType, previousLogType := common.MainDatabaseType(), common.LogDatabaseType()
	previousRedisEnabled := common.RedisEnabled

	for _, dialect := range []struct {
		name   string
		env    string
		dbType common.DatabaseType
	}{
		{"sqlite", "", common.DatabaseTypeSQLite},
		{"mysql", "TEST_MYSQL_DSN", common.DatabaseTypeMySQL},
		{"postgres", "TEST_POSTGRES_DSN", common.DatabaseTypePostgreSQL},
	} {
		t.Run(dialect.name, func(t *testing.T) {
			prefix := fmt.Sprintf("bill_%d_", time.Now().UnixNano())
			var (
				db  *gorm.DB
				err error
			)
			switch dialect.dbType {
			case common.DatabaseTypeSQLite:
				dsn := fmt.Sprintf("file:bill_%s_%d?mode=memory&cache=shared", strings.ReplaceAll(t.Name(), "/", "_"), time.Now().UnixNano())
				db, err = gorm.Open(sqlite.Open(dsn), &gorm.Config{})
			case common.DatabaseTypeMySQL:
				dsn := strings.TrimSpace(os.Getenv(dialect.env))
				if dsn == "" {
					t.Skipf("%s is not configured", dialect.env)
				}
				db, err = gorm.Open(mysql.Open(dsn), &gorm.Config{
					NamingStrategy: schema.NamingStrategy{TablePrefix: prefix},
				})
			case common.DatabaseTypePostgreSQL:
				dsn := strings.TrimSpace(os.Getenv(dialect.env))
				if dsn == "" {
					t.Skipf("%s is not configured", dialect.env)
				}
				db, err = gorm.Open(postgres.New(postgres.Config{DSN: dsn, PreferSimpleProtocol: true}), &gorm.Config{
					NamingStrategy: schema.NamingStrategy{TablePrefix: prefix},
				})
			}
			require.NoError(t, err)
			DB, LOG_DB = db, db
			common.SetDatabaseTypes(dialect.dbType, dialect.dbType)
			common.RedisEnabled = false
			initCol()

			sqlDB, dbErr := db.DB()
			require.NoError(t, dbErr)
			t.Cleanup(func() {
				DB, LOG_DB = previousDB, previousLogDB
				common.SetDatabaseTypes(previousMainType, previousLogType)
				initCol()
				common.RedisEnabled = previousRedisEnabled
				_ = PurgeSubscriptionPlanCache()
				_ = sqlDB.Close()
			})

			require.NoError(t, PurgeSubscriptionPlanCache())
			require.NoError(t, db.AutoMigrate(&User{}, &SubscriptionPlan{}, &UserSubscription{}, &TopUp{}, &SubscriptionOrder{}, &Redemption{}, &Team{}, &TeamPlan{}, &TeamQuotaPack{}, &TeamOrder{}, &Log{}))
			run(t)
		})
	}
}

type billTestFixture struct {
	user1 User
	user2 User
	plan  SubscriptionPlan
}

func seedBillTestData(t *testing.T) billTestFixture {
	t.Helper()
	now := common.GetTimestamp()

	user1 := User{Username: "bill-user-1", AffCode: "bill-user-1", Group: "default", Status: common.UserStatusEnabled, Quota: 10_000_000}
	user2 := User{Username: "bill-user-2", AffCode: "bill-user-2", Group: "default", Status: common.UserStatusEnabled}
	require.NoError(t, DB.Create(&user1).Error)
	require.NoError(t, DB.Create(&user2).Error)

	plan := SubscriptionPlan{
		Title:         "Bill Plan",
		PriceAmount:   1,
		DurationUnit:  SubscriptionDurationMonth,
		DurationValue: 1,
		TotalAmount:   1000,
		Enabled:       true,
	}
	require.NoError(t, DB.Create(&plan).Error)
	InvalidateSubscriptionPlanCache(plan.Id)

	topUps := []TopUp{
		{UserId: user1.Id, Amount: 10, Money: 7.3, TradeNo: "RE-PAID", PaymentMethod: "alipay", PaymentProvider: PaymentProviderEpay, CreateTime: now - 100, CompleteTime: now - 90, Status: common.TopUpStatusSuccess},
		// Completed subscription orders are mirrored into top_ups; the mirror
		// must not show up as a second bill.
		{UserId: user1.Id, Amount: 0, Money: 9.99, TradeNo: "SUB-OLD", PaymentMethod: PaymentMethodStripe, CreateTime: now - 300, CompleteTime: now - 290, Status: common.TopUpStatusSuccess},
		{UserId: user1.Id, Amount: 20, Money: 14, TradeNo: "RE-PENDING", PaymentMethod: PaymentMethodStripe, PaymentProvider: PaymentProviderStripe, CreateTime: now - 50, Status: common.TopUpStatusPending},
		{UserId: user2.Id, Amount: 10, Money: 7.3, TradeNo: "RE-OTHER", PaymentMethod: "alipay", PaymentProvider: PaymentProviderEpay, CreateTime: now - 60, Status: common.TopUpStatusSuccess},
	}
	for i := range topUps {
		require.NoError(t, DB.Create(&topUps[i]).Error)
	}

	orders := []SubscriptionOrder{
		{UserId: user1.Id, PlanId: plan.Id, Money: 9.99, TradeNo: "SUB-OLD", PaymentMethod: PaymentMethodStripe, PaymentProvider: PaymentProviderStripe, Status: common.TopUpStatusSuccess, CreateTime: now - 300, CompleteTime: now - 290},
		// Legacy balance purchase: successful order without a top-up mirror.
		{UserId: user1.Id, PlanId: plan.Id, Money: 4.5, TradeNo: "SUB-NOMIRROR", PaymentMethod: PaymentMethodBalance, PaymentProvider: PaymentProviderBalance, Status: common.TopUpStatusSuccess, CreateTime: now - 200, CompleteTime: now - 190},
		{UserId: user1.Id, PlanId: plan.Id, Money: 9.99, TradeNo: "SUB-PENDING", Status: common.TopUpStatusPending, CreateTime: now - 10},
		{UserId: user2.Id, PlanId: plan.Id, Money: 9.99, TradeNo: "SUB-OTHER", Status: common.TopUpStatusPending, CreateTime: now - 5},
	}
	for i := range orders {
		require.NoError(t, DB.Create(&orders[i]).Error)
	}

	return billTestFixture{user1: user1, user2: user2, plan: plan}
}

func listBillsForTest(t *testing.T, userId int, all bool, page, pageSize int, keyword, kind, status string) ([]BillItem, int64) {
	t.Helper()
	pageInfo := &common.PageInfo{Page: page, PageSize: pageSize}
	items, total, err := ListBills(BillListQuery{
		UserId:   userId,
		All:      all,
		Keyword:  keyword,
		Kind:     kind,
		Status:   status,
		PageInfo: pageInfo,
	})
	require.NoError(t, err)
	return items, total
}

func billTradeNos(items []BillItem) []string {
	result := make([]string, 0, len(items))
	for _, item := range items {
		result = append(result, item.TradeNo)
	}
	return result
}

func TestBillListMergesOrdersAndDeduplicatesTopUpMirror(t *testing.T) {
	withBillTestDatabase(t, func(t *testing.T) {
		fixture := seedBillTestData(t)

		items, total := listBillsForTest(t, fixture.user1.Id, false, 1, 20, "", "", "")
		assert.EqualValues(t, 5, total)
		assert.Equal(t, []string{"SUB-PENDING", "RE-PENDING", "RE-PAID", "SUB-NOMIRROR", "SUB-OLD"}, billTradeNos(items))
		assert.Equal(t, BillKindSubscription, items[0].Kind)
		assert.Equal(t, BillKindWalletTopUp, items[1].Kind)
		assert.Equal(t, "Bill Plan", items[0].PlanTitle)
		assert.Equal(t, "Bill Plan", items[3].PlanTitle)
		assert.Empty(t, items[1].PlanTitle)

		subscriptions, subscriptionTotal := listBillsForTest(t, fixture.user1.Id, false, 1, 20, "", BillKindSubscription, "")
		assert.EqualValues(t, 3, subscriptionTotal)
		assert.Equal(t, []string{"SUB-PENDING", "SUB-NOMIRROR", "SUB-OLD"}, billTradeNos(subscriptions))
		require.Len(t, subscriptions, 3)
		assert.Equal(t, BillKindSubscription, subscriptions[0].Kind)
		assert.Zero(t, subscriptions[0].CreditQuota)

		pending, pendingTotal := listBillsForTest(t, fixture.user1.Id, false, 1, 20, "", "", common.TopUpStatusPending)
		assert.EqualValues(t, 2, pendingTotal)
		assert.Equal(t, []string{"SUB-PENDING", "RE-PENDING"}, billTradeNos(pending))

		oldOrder, oldOrderTotal := listBillsForTest(t, fixture.user1.Id, false, 1, 20, "SUB-OLD", "", "")
		assert.EqualValues(t, 1, oldOrderTotal)
		require.Len(t, oldOrder, 1)
		assert.Equal(t, BillKindSubscription, oldOrder[0].Kind)

		wildcard, wildcardTotal := listBillsForTest(t, fixture.user1.Id, false, 1, 20, "SUB-%", "", "")
		assert.EqualValues(t, 3, wildcardTotal)
		assert.Len(t, wildcard, 3)

		page1, _ := listBillsForTest(t, fixture.user1.Id, false, 1, 2, "", "", "")
		page2, _ := listBillsForTest(t, fixture.user1.Id, false, 2, 2, "", "", "")
		page3, total := listBillsForTest(t, fixture.user1.Id, false, 3, 2, "", "", "")
		assert.Equal(t, []string{"SUB-PENDING", "RE-PENDING"}, billTradeNos(page1))
		assert.Equal(t, []string{"RE-PAID", "SUB-NOMIRROR"}, billTradeNos(page2))
		assert.Equal(t, []string{"SUB-OLD"}, billTradeNos(page3))
		assert.EqualValues(t, 5, total)

		otherUser, otherTotal := listBillsForTest(t, fixture.user2.Id, false, 1, 20, "", "", "")
		assert.EqualValues(t, 2, otherTotal)
		assert.Equal(t, []string{"SUB-OTHER", "RE-OTHER"}, billTradeNos(otherUser))

		allItems, allTotal := listBillsForTest(t, 0, true, 1, 20, "", "", "")
		assert.EqualValues(t, 7, allTotal)
		assert.Len(t, allItems, 7)

		// The user-side list keeps the established 30-day window; the admin
		// view does not.
		now := common.GetTimestamp()
		require.NoError(t, DB.Create(&TopUp{UserId: fixture.user1.Id, Amount: 1, Money: 1, TradeNo: "RE-OLD", PaymentMethod: "alipay", PaymentProvider: PaymentProviderEpay, CreateTime: now - 31*24*60*60, Status: common.TopUpStatusSuccess}).Error)
		require.NoError(t, DB.Create(&SubscriptionOrder{UserId: fixture.user1.Id, PlanId: fixture.plan.Id, Money: 1, TradeNo: "SUB-OLD-2", Status: common.TopUpStatusPending, CreateTime: now - 31*24*60*60}).Error)
		_, userTotal := listBillsForTest(t, fixture.user1.Id, false, 1, 20, "", "", "")
		assert.EqualValues(t, 5, userTotal)
		_, adminTotal := listBillsForTest(t, 0, true, 1, 20, "", "", "")
		assert.EqualValues(t, 9, adminTotal)
	})
}

func TestBillDetailOwnershipAndPayableState(t *testing.T) {
	withBillTestDatabase(t, func(t *testing.T) {
		fixture := seedBillTestData(t)

		bill, err := CreateSubscriptionBill(fixture.user1.Id, fixture.plan.Id)
		require.NoError(t, err)
		require.NotEmpty(t, bill.TradeNo)
		assert.True(t, strings.HasPrefix(bill.TradeNo, "BILLSUB"+fmt.Sprint(fixture.user1.Id)))
		assert.Equal(t, common.TopUpStatusPending, bill.Status)
		assert.Equal(t, fixture.plan.PriceAmount, bill.Money)
		assert.Empty(t, bill.PaymentProvider)

		detail, err := BillDetailForViewer(fixture.user1.Id, bill.TradeNo)
		require.NoError(t, err)
		assert.Equal(t, BillKindSubscription, detail.Kind)
		assert.True(t, detail.Payable)
		assert.True(t, detail.AllowBalancePay)
		assert.EqualValues(t, 500_000, detail.BalanceCost)
		require.NotNil(t, detail.Plan)
		assert.Equal(t, fixture.plan.Title, detail.Plan.Title)

		_, err = BillDetailForViewer(fixture.user2.Id, bill.TradeNo)
		assert.ErrorIs(t, err, ErrBillNotFound)

		adminDetail, err := BillDetailForViewer(0, bill.TradeNo)
		require.NoError(t, err)
		assert.True(t, adminDetail.Payable)

		topUpDetail, err := BillDetailForViewer(fixture.user1.Id, "RE-PAID")
		require.NoError(t, err)
		assert.Equal(t, BillKindWalletTopUp, topUpDetail.Kind)
		assert.False(t, topUpDetail.Payable)
		assert.Nil(t, topUpDetail.Plan)

		_, err = BillDetailForViewer(fixture.user1.Id, "does-not-exist")
		assert.ErrorIs(t, err, ErrBillNotFound)
	})
}

func TestCreateSubscriptionBillValidations(t *testing.T) {
	withBillTestDatabase(t, func(t *testing.T) {
		fixture := seedBillTestData(t)

		disabledPlan := SubscriptionPlan{Title: "Disabled", PriceAmount: 1, DurationUnit: SubscriptionDurationMonth, DurationValue: 1, Enabled: false}
		require.NoError(t, DB.Create(&disabledPlan).Error)
		// The model tag defaults `enabled` to true, so force the stored value.
		require.NoError(t, DB.Model(&SubscriptionPlan{}).Where("id = ?", disabledPlan.Id).Update("enabled", false).Error)
		InvalidateSubscriptionPlanCache(disabledPlan.Id)
		_, err := CreateSubscriptionBill(fixture.user1.Id, disabledPlan.Id)
		require.Error(t, err)
		assert.Contains(t, err.Error(), "Subscription plan is not enabled")

		limitedPlan := SubscriptionPlan{Title: "Limited", PriceAmount: 1, DurationUnit: SubscriptionDurationMonth, DurationValue: 1, Enabled: true, MaxPurchasePerUser: 1}
		require.NoError(t, DB.Create(&limitedPlan).Error)
		InvalidateSubscriptionPlanCache(limitedPlan.Id)
		require.NoError(t, DB.Create(&UserSubscription{UserId: fixture.user1.Id, PlanId: limitedPlan.Id, AmountTotal: 1, Status: "active", StartTime: common.GetTimestamp(), EndTime: common.GetTimestamp() + 30*24*60*60}).Error)
		_, err = CreateSubscriptionBill(fixture.user1.Id, limitedPlan.Id)
		require.Error(t, err)
		assert.Contains(t, err.Error(), "Purchase limit")

		_, err = CreateSubscriptionBill(0, limitedPlan.Id)
		require.Error(t, err)
		_, err = CreateSubscriptionBill(fixture.user1.Id, 0)
		require.Error(t, err)
	})
}

func TestPaySubscriptionBillWithBalance(t *testing.T) {
	withBillTestDatabase(t, func(t *testing.T) {
		fixture := seedBillTestData(t)

		bill, err := CreateSubscriptionBill(fixture.user1.Id, fixture.plan.Id)
		require.NoError(t, err)

		require.NoError(t, PaySubscriptionBillWithBalance(fixture.user1.Id, bill.TradeNo))

		var user User
		require.NoError(t, DB.First(&user, fixture.user1.Id).Error)
		assert.Equal(t, 10_000_000-500_000, user.Quota)

		var order SubscriptionOrder
		require.NoError(t, DB.Where("trade_no = ?", bill.TradeNo).First(&order).Error)
		assert.Equal(t, common.TopUpStatusSuccess, order.Status)
		assert.Equal(t, PaymentMethodBalance, order.PaymentMethod)
		assert.Equal(t, PaymentProviderBalance, order.PaymentProvider)
		assert.NotZero(t, order.CompleteTime)

		var subscription UserSubscription
		require.NoError(t, DB.Where("user_id = ? AND plan_id = ?", fixture.user1.Id, fixture.plan.Id).First(&subscription).Error)
		assert.Equal(t, "active", subscription.Status)

		var mirror TopUp
		require.NoError(t, DB.Where("trade_no = ?", bill.TradeNo).First(&mirror).Error)
		assert.Equal(t, common.TopUpStatusSuccess, mirror.Status)
		assert.Equal(t, PaymentMethodBalance, mirror.PaymentMethod)

		// Completed bills reject a second payment and are no longer payable.
		assert.ErrorIs(t, PaySubscriptionBillWithBalance(fixture.user1.Id, bill.TradeNo), ErrBillNotPayable)
		detail, err := BillDetailForViewer(fixture.user1.Id, bill.TradeNo)
		require.NoError(t, err)
		assert.False(t, detail.Payable)
		assert.Equal(t, common.TopUpStatusSuccess, detail.Status)

		// Foreign bills are invisible to the payer.
		otherBill, err := CreateSubscriptionBill(fixture.user2.Id, fixture.plan.Id)
		require.NoError(t, err)
		assert.ErrorIs(t, PaySubscriptionBillWithBalance(fixture.user1.Id, otherBill.TradeNo), ErrBillNotFound)

		// Insufficient balance leaves the bill pending and creates no subscription.
		require.NoError(t, DB.Model(&User{}).Where("id = ?", fixture.user2.Id).Update("quota", 0).Error)
		err = PaySubscriptionBillWithBalance(fixture.user2.Id, otherBill.TradeNo)
		require.Error(t, err)
		assert.Contains(t, err.Error(), "Insufficient balance")
		var stillPending SubscriptionOrder
		require.NoError(t, DB.Where("trade_no = ?", otherBill.TradeNo).First(&stillPending).Error)
		assert.Equal(t, common.TopUpStatusPending, stillPending.Status)
		var otherSubscriptionCount int64
		require.NoError(t, DB.Model(&UserSubscription{}).Where("user_id = ? AND plan_id = ?", fixture.user2.Id, fixture.plan.Id).Count(&otherSubscriptionCount).Error)
		assert.Zero(t, otherSubscriptionCount)

		// Plans that disallow balance redemption reject the payment.
		require.NoError(t, DB.Model(&SubscriptionPlan{}).Where("id = ?", fixture.plan.Id).Updates(map[string]any{"allow_balance_pay": false, "max_purchase_per_user": 0}).Error)
		InvalidateSubscriptionPlanCache(fixture.plan.Id)
		thirdBill, err := CreateSubscriptionBill(fixture.user1.Id, fixture.plan.Id)
		require.NoError(t, err)
		err = PaySubscriptionBillWithBalance(fixture.user1.Id, thirdBill.TradeNo)
		require.Error(t, err)
		assert.Contains(t, err.Error(), "does not allow balance redemption")
	})
}

func TestBeginSubscriptionBillPaymentRejectsProviderSwitch(t *testing.T) {
	withBillTestDatabase(t, func(t *testing.T) {
		fixture := seedBillTestData(t)

		bill, err := CreateSubscriptionBill(fixture.user1.Id, fixture.plan.Id)
		require.NoError(t, err)

		require.NoError(t, BeginSubscriptionBillPayment(bill.TradeNo, PaymentProviderStripe, PaymentMethodStripe))
		var order SubscriptionOrder
		require.NoError(t, DB.Where("trade_no = ?", bill.TradeNo).First(&order).Error)
		assert.Equal(t, PaymentProviderStripe, order.PaymentProvider)
		assert.Equal(t, PaymentMethodStripe, order.PaymentMethod)
		assert.Equal(t, PaymentProviderStripe, subscriptionBillCheckoutProvider(order.ProviderPayload))

		// Same provider can be retried (e.g. the user reopens the checkout).
		require.NoError(t, BeginSubscriptionBillPayment(bill.TradeNo, PaymentProviderStripe, PaymentMethodStripe))

		// A different provider would orphan the already-issued checkout.
		err = BeginSubscriptionBillPayment(bill.TradeNo, PaymentProviderCreem, PaymentMethodCreem)
		assert.ErrorIs(t, err, ErrBillPaymentConflict)

		require.NoError(t, DB.Model(&SubscriptionOrder{}).Where("trade_no = ?", bill.TradeNo).Update("status", common.TopUpStatusSuccess).Error)
		assert.ErrorIs(t, BeginSubscriptionBillPayment(bill.TradeNo, PaymentProviderStripe, PaymentMethodStripe), ErrBillNotPayable)
	})
}

func TestManualCompleteTopUpCompletesSubscriptionBill(t *testing.T) {
	withBillTestDatabase(t, func(t *testing.T) {
		fixture := seedBillTestData(t)

		bill, err := CreateSubscriptionBill(fixture.user1.Id, fixture.plan.Id)
		require.NoError(t, err)

		// The admin "complete order" action grants the subscription instead of
		// crediting wallet quota for a subscription bill.
		require.NoError(t, ManualCompleteTopUp(bill.TradeNo, "127.0.0.1"))

		var order SubscriptionOrder
		require.NoError(t, DB.Where("trade_no = ?", bill.TradeNo).First(&order).Error)
		assert.Equal(t, common.TopUpStatusSuccess, order.Status)

		var subscriptionCount int64
		require.NoError(t, DB.Model(&UserSubscription{}).Where("user_id = ? AND plan_id = ?", fixture.user1.Id, fixture.plan.Id).Count(&subscriptionCount).Error)
		assert.EqualValues(t, 1, subscriptionCount)

		var user User
		require.NoError(t, DB.First(&user, fixture.user1.Id).Error)
		assert.Equal(t, 10_000_000, user.Quota, "manual completion must not credit wallet quota")

		err = ManualCompleteTopUp(bill.TradeNo, "127.0.0.1")
		require.Error(t, err)
		assert.Contains(t, err.Error(), "cannot be completed")
	})
}

func createRedemptionBillFixture(t *testing.T, userId int, name string, quota int, redeemedTime int64) *Redemption {
	t.Helper()
	redemption := &Redemption{
		UserId:       userId,
		Key:          fmt.Sprintf("billkey%d%d", redeemedTime, quota),
		Status:       common.RedemptionCodeStatusUsed,
		Name:         name,
		Quota:        quota,
		CreatedTime:  redeemedTime - 60,
		RedeemedTime: redeemedTime,
		UsedUserId:   userId,
	}
	require.NoError(t, DB.Create(redemption).Error)
	return redemption
}

func TestBillListIncludesRedemptionCredits(t *testing.T) {
	withBillTestDatabase(t, func(t *testing.T) {
		fixture := seedBillTestData(t)
		now := common.GetTimestamp()

		r1 := createRedemptionBillFixture(t, fixture.user1.Id, "Welcome bonus", 250_000, now-20)
		r2 := createRedemptionBillFixture(t, fixture.user1.Id, "Loyalty bonus", 100_000, now-25)
		createRedemptionBillFixture(t, fixture.user2.Id, "Other user bonus", 50_000, now-15)
		createRedemptionBillFixture(t, fixture.user1.Id, "Too old bonus", 10_000, now-31*24*60*60)
		r5 := createRedemptionBillFixture(t, fixture.user1.Id, "Cleaned up bonus", 30_000, now-22)
		// A redeemed code can be cleaned up by the admin tooling; the credit
		// must still appear in the bill history.
		require.NoError(t, DB.Delete(&Redemption{}, r5.Id).Error)
		// Unused codes are not bills.
		require.NoError(t, DB.Create(&Redemption{
			UserId:      fixture.user1.Id,
			Key:         "bill-key-unused",
			Status:      common.RedemptionCodeStatusEnabled,
			Name:        "Unused code",
			Quota:       999,
			CreatedTime: now - 10,
		}).Error)

		items, total := listBillsForTest(t, fixture.user1.Id, false, 1, 50, "", "", "")
		assert.EqualValues(t, 8, total, "5 seeded bills + 3 recent redemption credits")
		assert.Equal(t, []string{
			"SUB-PENDING",
			redemptionTradeNo(r1.Id),
			redemptionTradeNo(r5.Id),
			redemptionTradeNo(r2.Id),
			"RE-PENDING",
			"RE-PAID",
			"SUB-NOMIRROR",
			"SUB-OLD",
		}, billTradeNos(items))

		redemptionRows := make(map[int]BillItem, 3)
		for _, item := range items {
			if item.Kind == BillKindRedemption {
				redemptionRows[item.RedemptionCodeId] = item
			}
		}
		require.Len(t, redemptionRows, 3)
		first := redemptionRows[r1.Id]
		assert.Equal(t, redemptionTradeNo(r1.Id), first.TradeNo)
		assert.Equal(t, common.TopUpStatusSuccess, first.Status)
		assert.Equal(t, PaymentMethodRedemption, first.PaymentMethod)
		assert.Equal(t, PaymentProviderRedemption, first.PaymentProvider)
		assert.EqualValues(t, 250_000, first.Amount)
		assert.EqualValues(t, 250_000, first.CreditQuota)
		assert.Zero(t, first.Money)
		assert.Equal(t, "Welcome bonus", first.RedemptionCodeName)
		assert.Equal(t, "Cleaned up bonus", redemptionRows[r5.Id].RedemptionCodeName)

		// Wallet top-ups expose the quota their provider settles.
		quotaPerUnit := common.QuotaPerUnit
		byTradeNo := make(map[string]BillItem, len(items))
		for _, item := range items {
			byTradeNo[item.TradeNo] = item
		}
		assert.EqualValues(t, int64(10*quotaPerUnit), byTradeNo["RE-PAID"].CreditQuota)
		assert.EqualValues(t, int64(14*quotaPerUnit), byTradeNo["RE-PENDING"].CreditQuota)

		redemptions, redemptionTotal := listBillsForTest(t, fixture.user1.Id, false, 1, 50, "", BillKindRedemption, "")
		assert.EqualValues(t, 3, redemptionTotal)
		assert.Equal(t, []string{redemptionTradeNo(r1.Id), redemptionTradeNo(r5.Id), redemptionTradeNo(r2.Id)}, billTradeNos(redemptions))

		// A redemption bill can never be pending, so this filter yields nothing
		// instead of an empty union query.
		none, noneTotal := listBillsForTest(t, fixture.user1.Id, false, 1, 50, "", BillKindRedemption, common.TopUpStatusPending)
		assert.Zero(t, noneTotal)
		assert.Empty(t, none)

		successItems, successTotal := listBillsForTest(t, fixture.user1.Id, false, 1, 50, "", "", common.TopUpStatusSuccess)
		assert.EqualValues(t, 6, successTotal, "3 seeded successful bills + 3 redemption credits")
		successRedemptions := 0
		for _, item := range successItems {
			if item.Kind == BillKindRedemption {
				successRedemptions++
			}
		}
		assert.Equal(t, 3, successRedemptions)

		byId, byIdTotal := listBillsForTest(t, fixture.user1.Id, false, 1, 50, fmt.Sprintf("REDEEM-%d", r1.Id), "", "")
		assert.EqualValues(t, 1, byIdTotal)
		require.Len(t, byId, 1)
		assert.Equal(t, redemptionTradeNo(r1.Id), byId[0].TradeNo)

		byName, byNameTotal := listBillsForTest(t, fixture.user1.Id, false, 1, 50, "Loyalty bonus", "", "")
		assert.EqualValues(t, 1, byNameTotal)
		require.Len(t, byName, 1)
		assert.Equal(t, redemptionTradeNo(r2.Id), byName[0].TradeNo)

		_, adminTotal := listBillsForTest(t, 0, true, 1, 50, "", "", "")
		assert.EqualValues(t, 12, adminTotal, "7 seeded bills + 5 used redemption credits for all users")

		// Detail resolves the synthetic bill number, including cleaned-up and
		// foreign-bill protection.
		detail, err := BillDetailForViewer(fixture.user1.Id, redemptionTradeNo(r1.Id))
		require.NoError(t, err)
		assert.Equal(t, BillKindRedemption, detail.Kind)
		assert.EqualValues(t, 250_000, detail.CreditQuota)
		assert.Equal(t, "Welcome bonus", detail.RedemptionCodeName)
		assert.False(t, detail.Payable)

		_, err = BillDetailForViewer(fixture.user2.Id, redemptionTradeNo(r1.Id))
		assert.ErrorIs(t, err, ErrBillNotFound)

		cleanedUp, err := BillDetailForViewer(fixture.user1.Id, redemptionTradeNo(r5.Id))
		require.NoError(t, err)
		assert.Equal(t, "Cleaned up bonus", cleanedUp.RedemptionCodeName)

		adminDetail, err := BillDetailForViewer(0, redemptionTradeNo(r1.Id))
		require.NoError(t, err)
		assert.Equal(t, "Welcome bonus", adminDetail.RedemptionCodeName)

		_, err = BillDetailForViewer(fixture.user1.Id, "REDEEM-does-not-exist")
		assert.ErrorIs(t, err, ErrBillNotFound)

		topUpDetail, err := BillDetailForViewer(fixture.user1.Id, "RE-PAID")
		require.NoError(t, err)
		assert.EqualValues(t, int64(10*quotaPerUnit), topUpDetail.CreditQuota)
	})
}

func TestSubscriptionBillPaymentWindow(t *testing.T) {
	withBillTestDatabase(t, func(t *testing.T) {
		fixture := seedBillTestData(t)
		now := common.GetTimestamp()
		overdueAt := now - subscriptionBillPaymentWindowSeconds - 1

		createOverdueBill := func() *SubscriptionOrder {
			t.Helper()
			bill, err := CreateSubscriptionBill(fixture.user1.Id, fixture.plan.Id)
			require.NoError(t, err)
			require.NoError(t, DB.Model(&SubscriptionOrder{}).Where("trade_no = ?", bill.TradeNo).Update("create_time", overdueAt).Error)
			var stored SubscriptionOrder
			require.NoError(t, DB.Where("trade_no = ?", bill.TradeNo).First(&stored).Error)
			assert.True(t, isSubscriptionBillOverdue(&stored, now))
			return &stored
		}

		// A fresh bill is payable and reports its deadline.
		fresh, err := CreateSubscriptionBill(fixture.user1.Id, fixture.plan.Id)
		require.NoError(t, err)
		detail, err := BillDetailForViewer(fixture.user1.Id, fresh.TradeNo)
		require.NoError(t, err)
		assert.True(t, detail.Payable)
		assert.Equal(t, fresh.CreateTime+subscriptionBillPaymentWindowSeconds, detail.ExpiresAt)

		// Loading a payable bill past its deadline closes it and refuses payment.
		overdueViaLookup := createOverdueBill()
		_, err = GetPayableSubscriptionBill(fixture.user1.Id, overdueViaLookup.TradeNo)
		assert.ErrorIs(t, err, ErrBillExpired)
		expiredDetail, err := BillDetailForViewer(fixture.user1.Id, overdueViaLookup.TradeNo)
		require.NoError(t, err)
		assert.Equal(t, common.TopUpStatusExpired, expiredDetail.Status)
		assert.False(t, expiredDetail.Payable)
		assert.NotZero(t, expiredDetail.CompleteTime)
		assert.ErrorIs(t, PaySubscriptionBillWithBalance(fixture.user1.Id, overdueViaLookup.TradeNo), ErrBillNotPayable)
		assert.ErrorIs(t, CancelSubscriptionBill(fixture.user1.Id, overdueViaLookup.TradeNo), ErrBillNotPayable)

		// Each payment entry point also enforces the window by itself.
		overdueViaBegin := createOverdueBill()
		assert.ErrorIs(t, BeginSubscriptionBillPayment(overdueViaBegin.TradeNo, PaymentProviderStripe, PaymentMethodStripe), ErrBillExpired)
		var expiredAfterBegin SubscriptionOrder
		require.NoError(t, DB.Where("trade_no = ?", overdueViaBegin.TradeNo).First(&expiredAfterBegin).Error)
		assert.Equal(t, common.TopUpStatusExpired, expiredAfterBegin.Status)

		overdueViaBalance := createOverdueBill()
		assert.ErrorIs(t, PaySubscriptionBillWithBalance(fixture.user1.Id, overdueViaBalance.TradeNo), ErrBillExpired)
		var expiredAfterBalance SubscriptionOrder
		require.NoError(t, DB.Where("trade_no = ?", overdueViaBalance.TradeNo).First(&expiredAfterBalance).Error)
		assert.Equal(t, common.TopUpStatusExpired, expiredAfterBalance.Status)

		overdueViaCancel := createOverdueBill()
		assert.ErrorIs(t, CancelSubscriptionBill(fixture.user1.Id, overdueViaCancel.TradeNo), ErrBillExpired)
		var expiredAfterCancel SubscriptionOrder
		require.NoError(t, DB.Where("trade_no = ?", overdueViaCancel.TradeNo).First(&expiredAfterCancel).Error)
		assert.Equal(t, common.TopUpStatusExpired, expiredAfterCancel.Status)

		var user User
		require.NoError(t, DB.First(&user, fixture.user1.Id).Error)
		assert.Equal(t, 10_000_000, user.Quota, "an expired bill must not charge the wallet")
		var subscriptionCount int64
		require.NoError(t, DB.Model(&UserSubscription{}).Where("user_id = ? AND plan_id = ?", fixture.user1.Id, fixture.plan.Id).Count(&subscriptionCount).Error)
		assert.Zero(t, subscriptionCount)

		// The background sweep closes due bills without touching fresh ones.
		dueBill := createOverdueBill()
		freshBill, err := CreateSubscriptionBill(fixture.user1.Id, fixture.plan.Id)
		require.NoError(t, err)
		swept, err := ExpireOverdueSubscriptionBills(10)
		require.NoError(t, err)
		assert.EqualValues(t, 1, swept)
		var dueOrder, freshOrder SubscriptionOrder
		require.NoError(t, DB.Where("trade_no = ?", dueBill.TradeNo).First(&dueOrder).Error)
		require.NoError(t, DB.Where("trade_no = ?", freshBill.TradeNo).First(&freshOrder).Error)
		assert.Equal(t, common.TopUpStatusExpired, dueOrder.Status)
		assert.Equal(t, common.TopUpStatusPending, freshOrder.Status)

		// Cancelling a fresh bill closes it and it can no longer be paid.
		require.NoError(t, CancelSubscriptionBill(fixture.user1.Id, freshBill.TradeNo))
		var cancelled SubscriptionOrder
		require.NoError(t, DB.Where("trade_no = ?", freshBill.TradeNo).First(&cancelled).Error)
		assert.Equal(t, common.TopUpStatusCancelled, cancelled.Status)
		assert.NotZero(t, cancelled.CompleteTime)
		assert.ErrorIs(t, CancelSubscriptionBill(fixture.user1.Id, freshBill.TradeNo), ErrBillNotPayable)
		assert.ErrorIs(t, PaySubscriptionBillWithBalance(fixture.user1.Id, freshBill.TradeNo), ErrBillNotPayable)
		assert.ErrorIs(t, CancelSubscriptionBill(fixture.user2.Id, dueBill.TradeNo), ErrBillNotFound)

		cancelledDetail, err := BillDetailForViewer(fixture.user1.Id, freshBill.TradeNo)
		require.NoError(t, err)
		assert.Equal(t, common.TopUpStatusCancelled, cancelledDetail.Status)
		assert.False(t, cancelledDetail.Payable)

		cancelledBills, cancelledTotal := listBillsForTest(t, fixture.user1.Id, false, 1, 50, "", "", common.TopUpStatusCancelled)
		assert.EqualValues(t, 1, cancelledTotal)
		require.Len(t, cancelledBills, 1)
		assert.Equal(t, freshBill.TradeNo, cancelledBills[0].TradeNo)
	})
}

func TestBillCancelAndPayabilityForTopUpAndTeamOrders(t *testing.T) {
	withBillTestDatabase(t, func(t *testing.T) {
		fixture := seedBillTestData(t)
		now := common.GetTimestamp()

		topUp := TopUp{
			UserId:          fixture.user1.Id,
			Amount:          20,
			Money:           20,
			TradeNo:         "TOPUP-PENDING-1",
			PaymentMethod:   PaymentMethodStripe,
			PaymentProvider: PaymentProviderStripe,
			CreateTime:      now,
			Status:          common.TopUpStatusPending,
		}
		require.NoError(t, DB.Create(&topUp).Error)

		detail, err := BillDetailForViewer(fixture.user1.Id, topUp.TradeNo)
		require.NoError(t, err)
		assert.Equal(t, BillKindWalletTopUp, detail.Kind)
		assert.True(t, detail.Payable)

		require.NoError(t, CancelBill(fixture.user1.Id, topUp.TradeNo))
		var cancelledTopUp TopUp
		require.NoError(t, DB.First(&cancelledTopUp, topUp.Id).Error)
		assert.Equal(t, common.TopUpStatusCancelled, cancelledTopUp.Status)

		detail, err = BillDetailForViewer(fixture.user1.Id, topUp.TradeNo)
		require.NoError(t, err)
		assert.False(t, detail.Payable)
		assert.ErrorIs(t, CancelBill(fixture.user1.Id, topUp.TradeNo), ErrBillNotPayable)
		assert.ErrorIs(t, CancelBill(fixture.user2.Id, topUp.TradeNo), ErrBillNotFound)

		team := Team{Name: "Bill Team", OwnerId: fixture.user1.Id, Status: TeamStatusActive}
		require.NoError(t, DB.Create(&team).Error)
		teamPlan := TeamPlan{Title: "Team Pro", PricePerSeat: 12, Enabled: true}
		require.NoError(t, DB.Create(&teamPlan).Error)
		teamOrder := TeamOrder{
			Kind:          TeamOrderKindSeat,
			TeamId:        team.Id,
			PlanId:        teamPlan.Id,
			Seats:         2,
			Money:         24,
			TradeNo:       "TEAM-PENDING-1",
			Status:        TeamOrderStatusPending,
			PayerId:       fixture.user1.Id,
			PaymentMethod: TeamPaymentMethodBalance,
			Provider:      TeamPaymentProviderBalance,
			CreateTime:    now,
		}
		require.NoError(t, DB.Create(&teamOrder).Error)

		teamDetail, err := BillDetailForViewer(fixture.user1.Id, teamOrder.TradeNo)
		require.NoError(t, err)
		assert.Equal(t, BillKindTeam, teamDetail.Kind)
		assert.True(t, teamDetail.Payable)
		assert.True(t, teamDetail.AllowBalancePay)
		assert.EqualValues(t, int64(24*common.QuotaPerUnit), teamDetail.BalanceCost)

		require.NoError(t, CancelBill(fixture.user1.Id, teamOrder.TradeNo))
		var cancelledOrder TeamOrder
		require.NoError(t, DB.First(&cancelledOrder, teamOrder.Id).Error)
		assert.Equal(t, TeamOrderStatusCancelled, cancelledOrder.Status)
		assert.ErrorIs(t, CancelBill(fixture.user1.Id, teamOrder.TradeNo), ErrBillNotPayable)
		assert.ErrorIs(t, CancelBill(fixture.user2.Id, teamOrder.TradeNo), ErrBillNotFound)

		cancelledBills, cancelledTotal := listBillsForTest(t, fixture.user1.Id, false, 1, 50, "", "", common.TopUpStatusCancelled)
		assert.EqualValues(t, 2, cancelledTotal)
		assert.Contains(t, billTradeNos(cancelledBills), topUp.TradeNo)
		assert.Contains(t, billTradeNos(cancelledBills), teamOrder.TradeNo)
	})
}

func TestBillListIncludesTeamOrders(t *testing.T) {
	withBillTestDatabase(t, func(t *testing.T) {
		fixture := seedBillTestData(t)
		now := common.GetTimestamp()

		team := Team{Name: "测试团队", OwnerId: fixture.user1.Id, Status: TeamStatusActive}
		require.NoError(t, DB.Create(&team).Error)
		plan := TeamPlan{Title: "Team Pro", PricePerSeat: 12, Enabled: true}
		require.NoError(t, DB.Create(&plan).Error)
		pack := TeamQuotaPack{Name: "Add-on 10M", Price: 20, Quota: 10_000_000, Enabled: true}
		require.NoError(t, DB.Create(&pack).Error)

		insert := func(order TeamOrder) {
			t.Helper()
			if order.PaymentMethod == "" {
				order.PaymentMethod = TeamPaymentMethodBalance
				order.Provider = TeamPaymentProviderBalance
			}
			if order.Status == "" {
				order.Status = TeamOrderStatusSuccess
			}
			require.NoError(t, DB.Create(&order).Error)
		}
		insert(TeamOrder{Kind: TeamOrderKindSeat, TeamId: team.Id, PlanId: plan.Id, Seats: 4, Money: 48, TradeNo: "TEAMSEAT1", PayerId: fixture.user1.Id, CreateTime: now - 30, CompleteTime: now - 30})
		insert(TeamOrder{Kind: TeamOrderKindRenewal, TeamId: team.Id, PlanId: plan.Id, Seats: 2, Money: 24, TradeNo: "TEAMRENEW1", PayerId: fixture.user1.Id, CreateTime: now - 20, CompleteTime: now - 20})
		insert(TeamOrder{Kind: TeamOrderKindAddon, TeamId: team.Id, PackId: pack.Id, Money: 20, TradeNo: "TEAMADDON1", PayerId: fixture.user1.Id, CreateTime: now - 10, CompleteTime: now - 10})
		insert(TeamOrder{Kind: TeamOrderKindRefund, TeamId: team.Id, PlanId: plan.Id, SeatId: 1, Money: 12, TradeNo: "TEAMREFUND1", PayerId: fixture.user1.Id, CreateTime: now - 5, CompleteTime: now - 5})
		insert(TeamOrder{Kind: TeamOrderKindAddon, TeamId: team.Id, PackId: pack.Id, Money: 20, TradeNo: "TEAMADDON2", PayerId: fixture.user2.Id, CreateTime: now - 15, CompleteTime: now - 15})
		insert(TeamOrder{Kind: TeamOrderKindSeat, TeamId: team.Id, PlanId: plan.Id, Seats: 1, Money: 12, TradeNo: "TEAMSEATOLD", PayerId: fixture.user1.Id, CreateTime: now - 31*24*60*60, CompleteTime: now - 31*24*60*60})

		items, total := listBillsForTest(t, fixture.user1.Id, false, 1, 50, "", "", "")
		assert.EqualValues(t, 8, total, "5 seeded bills + 3 team purchases; refunds, old rows and other payers excluded")
		assert.Equal(t, []string{
			"TEAMADDON1",
			"SUB-PENDING",
			"TEAMRENEW1",
			"TEAMSEAT1",
			"RE-PENDING",
			"RE-PAID",
			"SUB-NOMIRROR",
			"SUB-OLD",
		}, billTradeNos(items))

		byTradeNo := make(map[string]BillItem, len(items))
		for _, item := range items {
			byTradeNo[item.TradeNo] = item
		}

		seat := byTradeNo["TEAMSEAT1"]
		assert.Equal(t, BillKindTeam, seat.Kind)
		assert.Equal(t, TeamOrderKindSeat, seat.TeamAction)
		assert.Equal(t, team.Id, seat.TeamId)
		assert.Equal(t, "测试团队", seat.TeamName)
		assert.Equal(t, plan.Id, seat.TeamPlanId)
		assert.Equal(t, "Team Pro", seat.TeamPlanName)
		assert.Equal(t, 4, seat.Seats)
		assert.EqualValues(t, 48, seat.Money)
		assert.Zero(t, seat.CreditQuota)
		assert.Equal(t, TeamPaymentMethodBalance, seat.PaymentMethod)

		renewal := byTradeNo["TEAMRENEW1"]
		assert.Equal(t, TeamOrderKindRenewal, renewal.TeamAction)
		assert.Equal(t, 2, renewal.Seats)

		addon := byTradeNo["TEAMADDON1"]
		assert.Equal(t, TeamOrderKindAddon, addon.TeamAction)
		assert.Equal(t, pack.Id, addon.TeamPackId)
		assert.Equal(t, "Add-on 10M", addon.TeamPackName)
		assert.Equal(t, 0, addon.Seats)

		teamBills, teamTotal := listBillsForTest(t, fixture.user1.Id, false, 1, 50, "", BillKindTeam, "")
		assert.EqualValues(t, 3, teamTotal)
		assert.Equal(t, []string{"TEAMADDON1", "TEAMRENEW1", "TEAMSEAT1"}, billTradeNos(teamBills))

		byKeyword, keywordTotal := listBillsForTest(t, fixture.user1.Id, false, 1, 50, "TEAMRENEW1", "", "")
		assert.EqualValues(t, 1, keywordTotal)
		require.Len(t, byKeyword, 1)
		assert.Equal(t, BillKindTeam, byKeyword[0].Kind)

		successItems, successTotal := listBillsForTest(t, fixture.user1.Id, false, 1, 50, "", "", common.TopUpStatusSuccess)
		assert.EqualValues(t, 6, successTotal, "3 seeded successful bills + 3 team purchases")
		successTeam := 0
		for _, item := range successItems {
			if item.Kind == BillKindTeam {
				successTeam++
			}
		}
		assert.Equal(t, 3, successTeam)

		_, adminTotal := listBillsForTest(t, 0, true, 1, 50, "", "", "")
		assert.EqualValues(t, 12, adminTotal, "7 seeded bills + 5 team purchases (refund excluded)")

		detail, err := BillDetailForViewer(fixture.user1.Id, "TEAMSEAT1")
		require.NoError(t, err)
		assert.Equal(t, BillKindTeam, detail.Kind)
		assert.Equal(t, "测试团队", detail.TeamName)
		assert.Equal(t, "Team Pro", detail.TeamPlanName)
		assert.False(t, detail.Payable)

		_, err = BillDetailForViewer(fixture.user2.Id, "TEAMSEAT1")
		assert.ErrorIs(t, err, ErrBillNotFound)

		adminDetail, err := BillDetailForViewer(0, "TEAMSEAT1")
		require.NoError(t, err)
		assert.Equal(t, TeamOrderKindSeat, adminDetail.TeamAction)

		_, err = BillDetailForViewer(fixture.user1.Id, "TEAMREFUND1")
		assert.ErrorIs(t, err, ErrBillNotFound)
	})
}
