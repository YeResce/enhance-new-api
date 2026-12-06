package controller

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

func setupServiceCatalogTest(t *testing.T) *gorm.DB {
	t.Helper()
	previousDB := model.DB
	previousLogDB := model.LOG_DB
	previousRedisEnabled := common.RedisEnabled
	previousMainType := common.MainDatabaseType()
	previousLogType := common.LogDatabaseType()
	common.SetDatabaseTypes(common.DatabaseTypeSQLite, common.DatabaseTypeSQLite)
	common.RedisEnabled = false
	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	require.NoError(t, err)
	model.DB = db
	model.LOG_DB = db
	require.NoError(t, db.AutoMigrate(
		&model.SubscriptionPlan{},
		&model.TeamPlan{},
		&model.TeamQuotaPack{},
	))
	t.Cleanup(func() {
		model.DB = previousDB
		model.LOG_DB = previousLogDB
		common.RedisEnabled = previousRedisEnabled
		common.SetDatabaseTypes(previousMainType, previousLogType)
		sqlDB, err := db.DB()
		if err == nil {
			_ = sqlDB.Close()
		}
	})
	return db
}

func setServiceCatalogCompliance(t *testing.T, confirmed bool) {
	t.Helper()
	paymentSetting := operation_setting.GetPaymentSetting()
	previousConfirmed := paymentSetting.ComplianceConfirmed
	previousVersion := paymentSetting.ComplianceTermsVersion
	t.Cleanup(func() {
		paymentSetting.ComplianceConfirmed = previousConfirmed
		paymentSetting.ComplianceTermsVersion = previousVersion
	})
	paymentSetting.ComplianceConfirmed = confirmed
	if confirmed {
		paymentSetting.ComplianceTermsVersion = operation_setting.CurrentComplianceTermsVersion
	}
}

func requestServiceCatalog(t *testing.T) (*httptest.ResponseRecorder, PublicServiceCatalog) {
	t.Helper()
	gin.SetMode(gin.TestMode)
	recorder := httptest.NewRecorder()
	context, _ := gin.CreateTestContext(recorder)
	context.Request = httptest.NewRequest(http.MethodGet, "/api/service-catalog", nil)
	GetServiceCatalog(context)
	var response struct {
		Success bool                 `json:"success"`
		Data    PublicServiceCatalog `json:"data"`
	}
	require.NoError(t, common.Unmarshal(recorder.Body.Bytes(), &response))
	return recorder, response.Data
}

func TestGetServiceCatalogListsEnabledPlansWithoutManagementFields(t *testing.T) {
	db := setupServiceCatalogTest(t)
	setServiceCatalogCompliance(t, true)

	personalPlans := []model.SubscriptionPlan{
		{Title: "Personal lower", PriceAmount: 5, SortOrder: 1, Enabled: true, StripePriceId: "stripe-private"},
		{Title: "Personal higher", PriceAmount: 10, SortOrder: 3, Enabled: true},
		{Title: "Personal disabled", PriceAmount: 15, SortOrder: 4, Enabled: false},
	}
	for i := range personalPlans {
		require.NoError(t, db.Create(&personalPlans[i]).Error)
		if personalPlans[i].Title == "Personal disabled" {
			require.NoError(t, db.Model(&personalPlans[i]).Update("enabled", false).Error)
		}
	}
	teamPlans := []model.TeamPlan{
		{Title: "Team lower", PricePerSeat: 4, QuotaPerSeat: 100, SortOrder: 1, Enabled: true, GroupRatios: `{"private":1}`},
		{Title: "Team higher", PricePerSeat: 8, QuotaPerSeat: 200, SortOrder: 2, Enabled: true},
		{Title: "Team disabled", PricePerSeat: 12, SortOrder: 3, Enabled: false},
	}
	for i := range teamPlans {
		require.NoError(t, db.Create(&teamPlans[i]).Error)
		if teamPlans[i].Title == "Team disabled" {
			require.NoError(t, db.Model(&teamPlans[i]).Update("enabled", false).Error)
		}
	}
	pack := model.TeamQuotaPack{Name: "Excluded pack", Price: 1, Quota: 1, Enabled: true}
	require.NoError(t, db.Create(&pack).Error)

	recorder, catalog := requestServiceCatalog(t)
	require.Equal(t, http.StatusOK, recorder.Code)
	require.Len(t, catalog.PersonalSubscriptions, 2)
	require.Len(t, catalog.TeamServices, 2)
	assert.Equal(t, []string{"Personal higher", "Personal lower"}, []string{
		catalog.PersonalSubscriptions[0].Title,
		catalog.PersonalSubscriptions[1].Title,
	})
	assert.Equal(t, []string{"Team lower", "Team higher"}, []string{
		catalog.TeamServices[0].Title,
		catalog.TeamServices[1].Title,
	})
	assert.Equal(t, model.ServiceDisplayModePreset, catalog.PersonalSubscriptions[0].DisplayConfig.Mode)
	assert.Equal(t, "standard", catalog.TeamServices[0].DisplayConfig.Style)
	assert.True(t, catalog.MarketingDisplay.Enabled)
	assert.Equal(t, []string{model.SubscriptionMarketingSavings, model.SubscriptionMarketingHighlights}, catalog.MarketingDisplay.Modules)

	body := recorder.Body.String()
	assert.NotContains(t, body, "stripe-private")
	assert.NotContains(t, body, "stripe_price_id")
	assert.NotContains(t, body, "group_ratios")
	assert.NotContains(t, body, "release_threshold")
	assert.NotContains(t, body, "Excluded pack")
}

func TestGetServiceCatalogHidesAllPlansUntilComplianceIsConfirmed(t *testing.T) {
	db := setupServiceCatalogTest(t)
	setServiceCatalogCompliance(t, false)
	personal := model.SubscriptionPlan{Title: "Published personal", PriceAmount: 5, Enabled: true}
	team := model.TeamPlan{Title: "Published team", PricePerSeat: 4, Enabled: true}
	require.NoError(t, db.Create(&personal).Error)
	require.NoError(t, db.Create(&team).Error)

	recorder, catalog := requestServiceCatalog(t)
	require.Equal(t, http.StatusOK, recorder.Code)
	assert.Empty(t, catalog.PersonalSubscriptions)
	assert.Empty(t, catalog.TeamServices)
}
