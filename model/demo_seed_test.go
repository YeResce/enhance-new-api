package model

import (
	"os"
	"testing"

	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/driver/mysql"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
	"gorm.io/gorm/schema"
)

// demoSeedDialects covers every supported primary database; MySQL and
// PostgreSQL run when TEST_MYSQL_DSN / TEST_POSTGRES_DSN are configured.
var demoSeedDialects = []string{"sqlite", "mysql", "postgres"}

// useDemoSeedMatrixDB points DB at an empty subscription catalog on dialect so
// the seed runs against the real schema of that database.
func useDemoSeedMatrixDB(t *testing.T, dialect string) *gorm.DB {
	t.Helper()
	var dialector gorm.Dialector
	switch dialect {
	case "sqlite":
		dialector = sqlite.Open(":memory:")
	case "mysql":
		dsn := os.Getenv("TEST_MYSQL_DSN")
		if dsn == "" {
			t.Skip("TEST_MYSQL_DSN is not configured")
		}
		dialector = mysql.Open(dsn)
	case "postgres":
		dsn := os.Getenv("TEST_POSTGRES_DSN")
		if dsn == "" {
			t.Skip("TEST_POSTGRES_DSN is not configured")
		}
		dialector = postgres.Open(dsn)
	}
	db, err := gorm.Open(dialector, &gorm.Config{NamingStrategy: schema.NamingStrategy{TablePrefix: "demo_seed_test_"}})
	require.NoError(t, err)
	sqlDB, err := db.DB()
	require.NoError(t, err)
	sqlDB.SetMaxOpenConns(1)

	models := []any{&SubscriptionPlan{}, &TeamPlan{}, &TeamQuotaPack{}, &SystemTask{}}
	require.NoError(t, db.Migrator().DropTable(models...))
	require.NoError(t, db.AutoMigrate(models...))

	previousDB := DB
	DB = db
	t.Cleanup(func() {
		DB = previousDB
		_ = db.Migrator().DropTable(models...)
		require.NoError(t, sqlDB.Close())
	})

	var version string
	versionQuery := "SELECT version()"
	if dialect == "sqlite" {
		versionQuery = "SELECT sqlite_version()"
	}
	require.NoError(t, db.Raw(versionQuery).Scan(&version).Error)
	t.Logf("%s version: %s", dialect, version)
	return db
}

func TestSeedSubscriptionDemoDataFillsEachEmptyCatalogOnce(t *testing.T) {
	for _, dialect := range demoSeedDialects {
		t.Run(dialect, func(t *testing.T) {
			db := useDemoSeedMatrixDB(t, dialect)

			require.NoError(t, SeedSubscriptionDemoData())

			var plans []SubscriptionPlan
			require.NoError(t, db.Find(&plans).Error)
			require.Len(t, plans, 1)
			assert.Equal(t, "Demo Monthly Plan", plans[0].Title)
			assert.True(t, plans[0].Enabled)
			require.NotNil(t, plans[0].AllowBalancePay)
			assert.True(t, *plans[0].AllowBalancePay)

			var teamPlans []TeamPlan
			require.NoError(t, db.Find(&teamPlans).Error)
			require.Len(t, teamPlans, 1)
			assert.Equal(t, "Demo Team Plan", teamPlans[0].Title)
			assert.True(t, teamPlans[0].Enabled)
			assert.EqualValues(t, 5_000_000, teamPlans[0].QuotaPerSeat)

			var packs []TeamQuotaPack
			require.NoError(t, db.Find(&packs).Error)
			require.Len(t, packs, 1)
			assert.Equal(t, "Demo Add-on Pack", packs[0].Name)
			assert.True(t, packs[0].Enabled)

			// A restart over the seeded catalogs must not insert a second copy.
			require.NoError(t, SeedSubscriptionDemoData())
			require.NoError(t, db.Find(&plans).Error)
			assert.Len(t, plans, 1)
			require.NoError(t, db.Find(&teamPlans).Error)
			assert.Len(t, teamPlans, 1)
			require.NoError(t, db.Find(&packs).Error)
			assert.Len(t, packs, 1)
		})
	}
}

func TestSeedSubscriptionDemoDataKeepsCatalogWithExistingRecords(t *testing.T) {
	for _, dialect := range demoSeedDialects {
		t.Run(dialect, func(t *testing.T) {
			db := useDemoSeedMatrixDB(t, dialect)

			existing := &SubscriptionPlan{
				Title:            "Existing Plan",
				PriceAmount:      5,
				Currency:         "USD",
				DurationUnit:     SubscriptionDurationMonth,
				DurationValue:    1,
				QuotaResetPeriod: SubscriptionResetNever,
				Enabled:          true,
				TotalAmount:      1000,
			}
			require.NoError(t, db.Create(existing).Error)

			require.NoError(t, SeedSubscriptionDemoData())

			var plans []SubscriptionPlan
			require.NoError(t, db.Find(&plans).Error)
			require.Len(t, plans, 1)
			assert.Equal(t, "Existing Plan", plans[0].Title)

			// The catalogs that were still empty receive their demo record.
			var teamPlans []TeamPlan
			require.NoError(t, db.Find(&teamPlans).Error)
			assert.Len(t, teamPlans, 1)
			var packs []TeamQuotaPack
			require.NoError(t, db.Find(&packs).Error)
			assert.Len(t, packs, 1)
		})
	}
}
