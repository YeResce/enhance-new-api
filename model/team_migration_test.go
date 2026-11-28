package model

import (
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

// TestTeamMigrationIdempotentSQLite runs the team tables' AutoMigrate twice
// on a fresh in-memory SQLite database: the second pass must be a no-op and
// keep data intact (§7.4 迁移跑两遍; full matrix blocked, see handoff).
func TestTeamMigrationIdempotentSQLite(t *testing.T) {
	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	require.NoError(t, err)
	sqlDB, err := db.DB()
	require.NoError(t, err)
	sqlDB.SetMaxOpenConns(1)

	common.SetDatabaseTypes(common.DatabaseTypeSQLite, common.DatabaseTypeSQLite)
	initCol()

	teamModels := []any{
		&Team{}, &TeamMember{}, &TeamInvitation{}, &TeamPlan{}, &TeamQuotaPack{},
		&TeamSubscription{}, &TeamSeat{}, &TeamQuotaAccount{}, &TeamQuotaLedger{},
		&TeamUsageRecord{}, &TeamOrder{}, &TeamAuditLog{},
		&Token{}, &User{},
	}

	require.NoError(t, db.AutoMigrate(teamModels...), "first migration must succeed")

	// Seed rows so the second pass must preserve them.
	team := &Team{Name: "Migrate", OwnerId: 1, Status: TeamStatusActive}
	require.NoError(t, db.Create(team).Error)
	account := &TeamQuotaAccount{TeamId: team.Id, PoolCycleGranted: 42}
	require.NoError(t, db.Create(account).Error)
	token := &Token{UserId: 1, Key: "sk-migrate", Status: common.TokenStatusEnabled}
	require.NoError(t, db.Create(token).Error)

	require.NoError(t, db.AutoMigrate(teamModels...), "second migration must be idempotent")

	var count int64
	require.NoError(t, db.Model(&Team{}).Where("id = ?", team.Id).Count(&count).Error)
	assert.Equal(t, int64(1), count, "existing data survives the second migration")

	var accountAfter TeamQuotaAccount
	require.NoError(t, db.First(&accountAfter, "team_id = ?", team.Id).Error)
	assert.Equal(t, int64(42), accountAfter.PoolCycleGranted)

	// The token columns added for team keys exist and hold defaults.
	var tokenAfter Token
	require.NoError(t, db.First(&tokenAfter, "id = ?", token.Id).Error)
	assert.Equal(t, 0, tokenAfter.TeamId)
	assert.Equal(t, 0, tokenAfter.TeamCreatedBy)
}
