package model

import (
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

func TestLegacyServiceDisplayConfigDefaultsToStandardCard(t *testing.T) {
	raw, err := CanonicalServiceDisplayConfigJSON("", ServiceDisplayPersonal)
	require.NoError(t, err)

	config := ParseServiceDisplayConfig(raw, ServiceDisplayPersonal)
	assert.Equal(t, ServiceDisplayModePreset, config.Mode)
	assert.Equal(t, "standard", config.Style)
	assert.Equal(t, []string{"quota", "duration", "reset_period"}, config.Fields)

	legacy := ParseServiceDisplayConfig("", ServiceDisplayTeam)
	assert.Equal(t, ServiceDisplayModePreset, legacy.Mode)
	assert.Equal(t, "standard", legacy.Style)
	assert.Equal(t, []string{"quota_per_seat", "duration_months", "min_seats", "max_seats", "shared_pool"}, legacy.Fields)
}

func TestServiceDisplayConfigRejectsUnknownAndUnboundTemplateFields(t *testing.T) {
	tests := []struct {
		name   string
		kind   string
		config ServiceDisplayConfig
	}{
		{
			name: "unknown style",
			kind: ServiceDisplayPersonal,
			config: ServiceDisplayConfig{
				Mode: ServiceDisplayModePreset, Style: "custom-css", Theme: "default",
			},
		},
		{
			name: "management field",
			kind: ServiceDisplayTeam,
			config: ServiceDisplayConfig{
				Mode: ServiceDisplayModeCustomTemplate, Style: "standard", Theme: "default",
				Fields: []string{"group_ratios"},
			},
		},
		{
			name: "unselected template field",
			kind: ServiceDisplayPersonal,
			config: ServiceDisplayConfig{
				Mode: ServiceDisplayModeCustomTemplate, Style: "standard", Theme: "default",
				Fields: []string{"quota"},
				Blocks: []ServiceDisplayBlock{{Type: "field", Field: "upgrade_group"}},
			},
		},
		{
			name: "arbitrary markup block",
			kind: ServiceDisplayPersonal,
			config: ServiceDisplayConfig{
				Mode: ServiceDisplayModeCustomTemplate, Style: "standard", Theme: "default",
				Blocks: []ServiceDisplayBlock{{Type: "<script>"}},
			},
		},
		{
			name: "repeated highlight",
			kind: ServiceDisplayPersonal,
			config: ServiceDisplayConfig{
				Mode: ServiceDisplayModePresetCustom, Style: "standard", Theme: "default",
				Highlights: []string{"Priority support", "Priority support"},
			},
		},
		{
			name: "repeated template block",
			kind: ServiceDisplayPersonal,
			config: ServiceDisplayConfig{
				Mode: ServiceDisplayModeCustomTemplate, Style: "standard", Theme: "default",
				Blocks: []ServiceDisplayBlock{{Type: "title"}, {Type: "title"}},
			},
		},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			data, err := common.Marshal(test.config)
			require.NoError(t, err)
			require.Error(t, ValidateServiceDisplayConfig(string(data), test.kind))
		})
	}
}

func TestServiceDisplayConfigLimitsCountUnicodeCharacters(t *testing.T) {
	config := ServiceDisplayConfig{
		Mode:        ServiceDisplayModePresetCustom,
		Style:       "standard",
		Theme:       "default",
		Description: strings.Repeat("服", 500),
		Badge:       "精选",
		Highlights:  []string{"每月额度"},
	}
	data, err := common.Marshal(config)
	require.NoError(t, err)
	require.NoError(t, ValidateServiceDisplayConfig(string(data), ServiceDisplayPersonal))

	config.Description += "服"
	data, err = common.Marshal(config)
	require.NoError(t, err)
	require.Error(t, ValidateServiceDisplayConfig(string(data), ServiceDisplayPersonal))
}

func TestLegacySubscriptionPlanDisplayColumnMigrationIsIdempotent(t *testing.T) {
	previousDB := DB
	previousMainType := common.MainDatabaseType()
	previousLogType := common.LogDatabaseType()
	common.SetDatabaseTypes(common.DatabaseTypeSQLite, common.DatabaseTypeSQLite)
	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	require.NoError(t, err)
	DB = db
	t.Cleanup(func() {
		DB = previousDB
		common.SetDatabaseTypes(previousMainType, previousLogType)
		sqlDB, err := db.DB()
		if err == nil {
			_ = sqlDB.Close()
		}
	})

	require.NoError(t, db.AutoMigrate(&SubscriptionPlan{}))
	legacyPlan := SubscriptionPlan{Title: "Legacy plan", PriceAmount: 12, Enabled: true}
	require.NoError(t, db.Create(&legacyPlan).Error)
	require.NoError(t, db.Migrator().DropColumn(&SubscriptionPlan{}, "DisplayConfig"))

	for range 2 {
		require.NoError(t, ensureSubscriptionPlanTableSQLite())
	}

	assert.True(t, db.Migrator().HasColumn(&SubscriptionPlan{}, "DisplayConfig"))
	var migrated SubscriptionPlan
	require.NoError(t, db.First(&migrated, legacyPlan.Id).Error)
	assert.Equal(t, legacyPlan.Title, migrated.Title)
	assert.Equal(t, legacyPlan.PriceAmount, migrated.PriceAmount)
	assert.Empty(t, migrated.DisplayConfig)
	assert.Equal(
		t,
		"standard",
		ParseServiceDisplayConfig(migrated.DisplayConfig, ServiceDisplayPersonal).Style,
	)
}

func TestServiceDisplayConfigAcceptsBoundedPresetAndTemplateLayouts(t *testing.T) {
	tests := []struct {
		name string
		kind string
		cfg  ServiceDisplayConfig
	}{
		{
			name: "custom content",
			kind: ServiceDisplayPersonal,
			cfg: ServiceDisplayConfig{
				Mode: ServiceDisplayModePresetCustom, Style: "recommended", Theme: "green",
				Description: "Personal access", Badge: "Popular",
				Highlights: []string{"Monthly quota"},
				Fields:     []string{"duration", "quota"},
			},
		},
		{
			name: "selected fields in custom template",
			kind: ServiceDisplayTeam,
			cfg: ServiceDisplayConfig{
				Mode: ServiceDisplayModeCustomTemplate, Style: "compact", Theme: "coral",
				Fields: []string{"quota_per_seat", "max_seats"},
				Blocks: []ServiceDisplayBlock{
					{Type: "title"},
					{Type: "field", Field: "max_seats"},
					{Type: "field", Field: "quota_per_seat"},
				},
			},
		},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			data, err := common.Marshal(test.cfg)
			require.NoError(t, err)
			require.NoError(t, ValidateServiceDisplayConfig(string(data), test.kind))
			canonical, err := CanonicalServiceDisplayConfigJSON(string(data), test.kind)
			require.NoError(t, err)
			assert.NotEmpty(t, canonical)
		})
	}
}

func TestSubscriptionMarketingDisplayAllowsNoModulesAndPreservesOrder(t *testing.T) {
	canonical, err := CanonicalSubscriptionMarketingDisplayConfigJSON(`{"enabled":true,"modules":[]}`)
	require.NoError(t, err)
	assert.Equal(t, []string{}, ParseSubscriptionMarketingDisplayConfig(canonical).Modules)

	canonical, err = CanonicalSubscriptionMarketingDisplayConfigJSON(`{"enabled":false,"modules":["highlights","savings"]}`)
	require.NoError(t, err)
	config := ParseSubscriptionMarketingDisplayConfig(canonical)
	assert.False(t, config.Enabled)
	assert.Equal(t, []string{SubscriptionMarketingHighlights, SubscriptionMarketingSavings}, config.Modules)
}

func TestServiceDisplayConfigPersistsPopularityAndUsageReferencePrice(t *testing.T) {
	config := DefaultServiceDisplayConfig(ServiceDisplayPersonal)
	config.Popular = true
	config.UsageReferencePrice = 25
	data, err := common.Marshal(config)
	require.NoError(t, err)
	canonical, err := CanonicalServiceDisplayConfigJSON(string(data), ServiceDisplayPersonal)
	require.NoError(t, err)
	parsed := ParseServiceDisplayConfig(canonical, ServiceDisplayPersonal)
	assert.True(t, parsed.Popular)
	assert.Equal(t, 25.0, parsed.UsageReferencePrice)

	config.UsageReferencePrice = -1
	data, err = common.Marshal(config)
	require.NoError(t, err)
	assert.Error(t, ValidateServiceDisplayConfig(string(data), ServiceDisplayPersonal))
}
