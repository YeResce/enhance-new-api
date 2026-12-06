package model

import (
	"strings"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

func TestIndependentSubscriptionBilling(t *testing.T) {
	t.Setenv("CRYPTO_SECRET", "subscription-billing-test-secret")
	withBillTestDatabase(t, func(t *testing.T) {
		for range 2 {
			require.NoError(t, DB.AutoMigrate(&Token{}, &Option{}, &SubscriptionAPIKey{},
				&SubscriptionSuspendedToken{}, &SubscriptionQuotaPeriod{}, &SubscriptionQuotaCharge{}))
			require.NoError(t, initializeIndependentBillingOption(DB))
		}
		var version string
		query := "SELECT version()"
		if common.UsingMainDatabase(common.DatabaseTypeSQLite) {
			query = "SELECT sqlite_version()"
		}
		require.NoError(t, DB.Raw(query).Scan(&version).Error)
		t.Logf("database version: %s", version)
		user := User{Username: "subscriber", AffCode: "sub-test", Status: common.UserStatusEnabled, Quota: 900}
		require.NoError(t, DB.Create(&user).Error)
		other := User{Username: "another-subscriber", AffCode: "sub-other", Status: common.UserStatusEnabled}
		require.NoError(t, DB.Create(&other).Error)
		ordinary := Token{UserId: user.Id, Name: "existing", Key: strings.Repeat("a", 48), Status: common.TokenStatusEnabled, ExpiredTime: -1, UnlimitedQuota: true}
		require.NoError(t, ordinary.Insert())
		plan := SubscriptionPlan{Title: "Test plan", DurationUnit: "day", DurationValue: 1, TotalAmount: 100}
		require.NoError(t, DB.Create(&plan).Error)
		a := UserSubscription{UserId: user.Id, PlanId: plan.Id, Status: "active", AmountTotal: 100, EndTime: time.Now().Add(time.Hour).Unix()}
		b := a
		require.NoError(t, DB.Create(&a).Error)
		require.NoError(t, DB.Create(&b).Error)

		_, err := SetSubscriptionBillingPreference(user.Id, IndependentBillingPreference, nil)
		require.ErrorIs(t, err, ErrIndependentBillingDisabled)
		require.NoError(t, SetIndependentBillingEnabled(true))
		preview, err := SetSubscriptionBillingPreference(user.Id, IndependentBillingPreference, nil)
		require.NoError(t, err)
		require.Len(t, preview, 1)
		_, err = SetSubscriptionBillingPreference(user.Id, IndependentBillingPreference, &preview)
		require.NoError(t, err)
		_, err = ValidateUserToken(ordinary.Key)
		assert.ErrorIs(t, err, ErrTokenInvalid)

		aKey, err := ManageSubscriptionAPIKey(user.Id, a.Id, false)
		require.NoError(t, err)
		bKey, err := ManageSubscriptionAPIKey(user.Id, b.Id, false)
		require.NoError(t, err)
		assert.NotEqual(t, aKey, bKey)
		activeToken, err := ValidateUserToken(strings.TrimPrefix(aKey, "sk-"))
		require.NoError(t, err)
		require.Equal(t, a.Id, activeToken.SubscriptionId)
		_, err = ReserveIndependentSubscription("wrong-key", user.Id, b.Id, activeToken.Key, 10)
		assert.ErrorIs(t, err, ErrIndependentSubscriptionQuota)
		_, err = ReserveIndependentSubscription("missing-key", user.Id, a.Id, "", 10)
		assert.ErrorIs(t, err, ErrIndependentSubscriptionQuota)
		_, err = ManageSubscriptionAPIKey(other.Id, a.Id, true)
		assert.Error(t, err)

		_, err = ReserveIndependentSubscription("charge-a", user.Id, a.Id, activeToken.Key, 80)
		require.NoError(t, err)
		charged, err := AdjustIndependentSubscription("charge-a", a.Id, 110, false)
		require.NoError(t, err)
		assert.EqualValues(t, 100, charged)
		charged, err = AdjustIndependentSubscription("charge-a", a.Id, 110, false)
		require.NoError(t, err)
		assert.EqualValues(t, 100, charged)
		_, err = ReserveIndependentSubscription("exhausted", user.Id, a.Id, activeToken.Key, 0)
		assert.ErrorIs(t, err, ErrIndependentSubscriptionQuota)
		require.NoError(t, DB.First(&b, b.Id).Error)
		assert.Zero(t, b.AmountUsed)
		require.NoError(t, DB.First(&user, user.Id).Error)
		assert.Equal(t, 900, user.Quota)
		require.NoError(t, DB.First(&a, a.Id).Error)
		require.NoError(t, DB.Transaction(func(tx *gorm.DB) error {
			return resetUserSubscriptionTx(tx, &a, &plan, common.GetTimestamp(), false)
		}))
		_, err = AdjustIndependentSubscription("charge-a", a.Id, 0, false)
		require.NoError(t, err)
		_, err = ReserveIndependentSubscription("new-period", user.Id, a.Id, activeToken.Key, 100)
		require.NoError(t, err)

		_, err = ManageSubscriptionAPIKey(user.Id, a.Id, true)
		require.NoError(t, err)
		_, err = SubscriptionToken(strings.TrimPrefix(aKey, "sk-"))
		assert.ErrorIs(t, err, gorm.ErrRecordNotFound)
		newKey, err := ManageSubscriptionAPIKey(user.Id, a.Id, false)
		require.NoError(t, err)
		assert.NotEqual(t, aKey, newKey)
		_, err = ValidateUserToken(strings.TrimPrefix(newKey, "sk-"))
		require.NoError(t, err)
		_, err = ReserveIndependentSubscription("stale-key", user.Id, a.Id, activeToken.Key, 0)
		assert.ErrorIs(t, err, ErrIndependentSubscriptionQuota)
		require.NoError(t, DB.Model(&b).UpdateColumn("end_time", common.GetTimestamp()-1).Error)
		_, err = ValidateUserToken(strings.TrimPrefix(bKey, "sk-"))
		assert.ErrorIs(t, err, ErrTokenInvalid)
		_, err = ManageSubscriptionAPIKey(user.Id, b.Id, false)
		assert.ErrorIs(t, err, gorm.ErrRecordNotFound)
		require.NoError(t, SetIndependentBillingEnabled(false))
		_, err = ValidateUserToken(strings.TrimPrefix(newKey, "sk-"))
		assert.ErrorIs(t, err, ErrTokenInvalid)
		_, err = ValidateUserToken(ordinary.Key)
		require.NoError(t, err)
	})
}
