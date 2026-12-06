package model

import (
	"errors"
	"os"
	"strconv"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/relaykit/dto"

	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/driver/mysql"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
	"gorm.io/gorm/schema"
)

func setupUserUpdateTestState(t *testing.T) {
	t.Helper()
	truncateTables(t)
	require.NoError(t, DB.Exec("DELETE FROM users").Error)

	oldRedisEnabled := common.RedisEnabled
	oldBatchUpdateEnabled := common.BatchUpdateEnabled
	common.RedisEnabled = false
	common.BatchUpdateEnabled = false
	t.Cleanup(func() {
		common.RedisEnabled = oldRedisEnabled
		common.BatchUpdateEnabled = oldBatchUpdateEnabled
	})
}

func createUserBindTestUser(t *testing.T) User {
	t.Helper()
	user := User{
		Username:    "bind-test-user",
		Password:    "unused-password-hash",
		Role:        common.RoleCommonUser,
		Status:      common.UserStatusEnabled,
		Group:       "default",
		AuthVersion: 1,
		AffCode:     "bind-test-aff-code",
	}
	require.NoError(t, DB.Create(&user).Error)
	return user
}

func TestUserUpdateDoesNotOverwriteConcurrentAccountingOrTokenChanges(t *testing.T) {
	setupUserUpdateTestState(t)

	user := User{
		Id:              1,
		Username:        "quota-race-user",
		Password:        "password",
		DisplayName:     "before",
		Status:          common.UserStatusEnabled,
		Quota:           1000,
		UsedQuota:       20,
		RequestCount:    3,
		AffCount:        2,
		AffQuota:        800,
		AffHistoryQuota: 1200,
	}
	user.SetAccessToken("old-token")
	require.NoError(t, DB.Create(&user).Error)

	staleUser, err := GetUserById(user.Id, true)
	require.NoError(t, err)

	require.NoError(t, DB.Model(&User{}).Where("id = ?", user.Id).Updates(map[string]any{
		"quota":              gorm.Expr("quota - ?", 400),
		"used_quota":         gorm.Expr("used_quota + ?", 400),
		"request_count":      gorm.Expr("request_count + ?", 1),
		"aff_count":          gorm.Expr("aff_count + ?", 1),
		"aff_quota":          gorm.Expr("aff_quota - ?", 500),
		"aff_debt":           75,
		"registration_ip":    "192.0.2.10",
		"device_fingerprint": "updated-fingerprint",
		"aff_history":        gorm.Expr("aff_history + ?", 500),
		"access_token":       "rotated-token",
	}).Error)

	staleUser.DisplayName = "after"
	require.NoError(t, staleUser.Update(false))

	var got User
	require.NoError(t, DB.First(&got, user.Id).Error)
	assert.Equal(t, "after", got.DisplayName)
	assert.Equal(t, 600, got.Quota)
	assert.Equal(t, 420, got.UsedQuota)
	assert.Equal(t, 4, got.RequestCount)
	assert.Equal(t, 3, got.AffCount)
	assert.Equal(t, 300, got.AffQuota)
	assert.Equal(t, 75, got.AffDebt)
	assert.Equal(t, "192.0.2.10", got.RegistrationIP)
	assert.Equal(t, "updated-fingerprint", got.DeviceFingerprint)
	assert.Equal(t, 1700, got.AffHistoryQuota)
	assert.Equal(t, "rotated-token", got.GetAccessToken())
}

func TestUsageAccountingSupportsSignedDirectAndBatchDeltas(t *testing.T) {
	setupUserUpdateTestState(t)
	resetBatchUpdateTestState(t)

	user := User{
		Id:           10,
		Username:     "usage-adjustment-user",
		Password:     "password",
		Status:       common.UserStatusEnabled,
		UsedQuota:    1000,
		RequestCount: 3,
	}
	channel := Channel{
		Id:        10,
		Name:      "usage-adjustment-channel",
		Key:       "sk-test",
		Status:    common.ChannelStatusEnabled,
		UsedQuota: 1000,
	}
	require.NoError(t, DB.Create(&user).Error)
	require.NoError(t, DB.Create(&channel).Error)

	UpdateUserUsedQuota(user.Id, -200)
	UpdateUserUsedQuota(user.Id, 50)
	UpdateChannelUsedQuota(channel.Id, -200)
	UpdateChannelUsedQuota(channel.Id, 50)

	var got User
	require.NoError(t, DB.Select("used_quota", "request_count").First(&got, user.Id).Error)
	assert.Equal(t, 850, got.UsedQuota)
	assert.Equal(t, 3, got.RequestCount)
	var gotChannel Channel
	require.NoError(t, DB.Select("used_quota").First(&gotChannel, channel.Id).Error)
	assert.Equal(t, int64(850), gotChannel.UsedQuota)

	common.BatchUpdateEnabled = true
	UpdateUserUsedQuota(user.Id, 400)
	UpdateUserUsedQuota(user.Id, -100)
	UpdateChannelUsedQuota(channel.Id, 400)
	UpdateChannelUsedQuota(channel.Id, -100)

	require.NoError(t, DB.Select("used_quota", "request_count").First(&got, user.Id).Error)
	assert.Equal(t, 850, got.UsedQuota, "batch deltas must remain queued until flush")
	assert.Equal(t, 3, got.RequestCount)
	require.NoError(t, DB.Select("used_quota").First(&gotChannel, channel.Id).Error)
	assert.Equal(t, int64(850), gotChannel.UsedQuota, "batch deltas must remain queued until flush")

	batchUpdate()
	require.NoError(t, DB.Select("used_quota", "request_count").First(&got, user.Id).Error)
	assert.Equal(t, 1150, got.UsedQuota)
	assert.Equal(t, 3, got.RequestCount)
	require.NoError(t, DB.Select("used_quota").First(&gotChannel, channel.Id).Error)
	assert.Equal(t, int64(1150), gotChannel.UsedQuota)
}

func TestRevokeUserAccessTokenOnlyClearsLegacyToken(t *testing.T) {
	setupUserUpdateTestState(t)

	createdAt := int64(100)
	user := User{
		Id:                   2,
		Username:             "token-revoke-user",
		Password:             "password",
		DisplayName:          "before",
		Status:               common.UserStatusEnabled,
		Quota:                1000,
		AffQuota:             800,
		AffHistoryQuota:      1200,
		AccessTokenCreatedAt: &createdAt,
	}
	user.SetAccessToken("legacy-token")
	require.NoError(t, DB.Create(&user).Error)

	require.NoError(t, DB.Model(&User{}).Where("id = ?", user.Id).Updates(map[string]any{
		"quota":        gorm.Expr("quota + ?", 500),
		"aff_quota":    gorm.Expr("aff_quota - ?", 500),
		"display_name": "concurrent-update",
	}).Error)

	tokenRef, err := RevokeUserAccessToken(user.Id)
	require.NoError(t, err)
	assert.Equal(t, AccessTokenFingerprint("legacy-token"), tokenRef)

	var got User
	require.NoError(t, DB.First(&got, user.Id).Error)
	assert.Empty(t, got.GetAccessToken())
	assert.Nil(t, got.AccessTokenCreatedAt)
	assert.Equal(t, "concurrent-update", got.DisplayName)
	assert.Equal(t, 1500, got.Quota)
	assert.Equal(t, 300, got.AffQuota)
	assert.Equal(t, 1200, got.AffHistoryQuota)
}

func TestRevokeUserAccessTokenRejectsSoftDeletedUser(t *testing.T) {
	setupUserUpdateTestState(t)

	user := User{
		Id:       3,
		Username: "deleted-token-revoke-user",
		Password: "password",
		Status:   common.UserStatusEnabled,
	}
	user.SetAccessToken("old-token")
	require.NoError(t, DB.Create(&user).Error)
	require.NoError(t, DB.Delete(&user).Error)

	_, err := RevokeUserAccessToken(user.Id)
	require.ErrorIs(t, err, gorm.ErrRecordNotFound)

	var got User
	require.NoError(t, DB.Unscoped().First(&got, user.Id).Error)
	assert.Equal(t, "old-token", got.GetAccessToken())
}

func TestUpdateUserSettingOnlyUpdatesSetting(t *testing.T) {
	setupUserUpdateTestState(t)

	user := User{
		Id:           2,
		Username:     "setting-user",
		Password:     "password",
		Status:       common.UserStatusEnabled,
		Quota:        1000,
		UsedQuota:    20,
		RequestCount: 3,
	}
	require.NoError(t, DB.Create(&user).Error)

	require.NoError(t, DB.Model(&User{}).Where("id = ?", user.Id).Updates(map[string]any{
		"quota":         gorm.Expr("quota - ?", 250),
		"used_quota":    gorm.Expr("used_quota + ?", 250),
		"request_count": gorm.Expr("request_count + ?", 1),
	}).Error)

	require.NoError(t, UpdateUserSetting(user.Id, dto.UserSetting{Language: "zh"}))

	var got User
	require.NoError(t, DB.First(&got, user.Id).Error)
	assert.Equal(t, 750, got.Quota)
	assert.Equal(t, 270, got.UsedQuota)
	assert.Equal(t, 4, got.RequestCount)
	assert.Equal(t, "zh", got.GetSetting().Language)
}

func TestEnsureEmailAvailableRejectsExistingEmailCaseInsensitive(t *testing.T) {
	setupUserUpdateTestState(t)

	require.NoError(t, DB.Create(&User{
		Username: "existing",
		Password: "old-password",
		Email:    "Taken@Example.com",
		Status:   common.UserStatusEnabled,
	}).Error)

	err := EnsureEmailAvailable(" taken@example.COM ", 0)
	require.ErrorIs(t, err, ErrEmailAlreadyTaken)

	user, err := GetUniqueUserByEmail("TAKEN@example.com")
	require.NoError(t, err)
	assert.Equal(t, "existing", user.Username)

	require.NoError(t, EnsureEmailAvailable("taken@example.com", user.Id))
}

func TestInsertRejectsDuplicateEmailWithoutUniqueIndex(t *testing.T) {
	setupUserUpdateTestState(t)

	require.NoError(t, DB.Create(&User{
		Username: "existing",
		Password: "old-password",
		Email:    "taken@example.com",
		Status:   common.UserStatusEnabled,
	}).Error)

	user := &User{
		Username: "oauth-user",
		Email:    "TAKEN@example.com",
		Role:     common.RoleCommonUser,
		Status:   common.UserStatusEnabled,
	}

	err := user.Insert(0)
	require.ErrorIs(t, err, ErrEmailAlreadyTaken)

	var count int64
	require.NoError(t, DB.Model(&User{}).Where("username = ?", "oauth-user").Count(&count).Error)
	assert.Zero(t, count)
}

func TestInsertKeepsBlankPasswordForPasswordlessUser(t *testing.T) {
	setupUserUpdateTestState(t)

	user := &User{
		Username: "passwordless-user",
		Role:     common.RoleCommonUser,
		Status:   common.UserStatusEnabled,
	}

	require.NoError(t, user.Insert(0))

	var stored User
	require.NoError(t, DB.Where("username = ?", user.Username).First(&stored).Error)
	assert.Empty(t, stored.Password)
}

func TestUpdateUserBindColumnOnlyTouchesTheBindingColumn(t *testing.T) {
	truncateTables(t)

	user := createUserBindTestUser(t)
	require.NoError(t, DB.Model(&User{}).Where("id = ?", user.Id).Updates(map[string]any{
		"role":   common.RoleAdminUser,
		"status": common.UserStatusEnabled,
		"group":  "vip",
	}).Error)

	require.NoError(t, UpdateUserBindColumn(user.Id, "github_id", "gh-12345"))

	reloaded, err := GetUserById(user.Id, true)
	require.NoError(t, err)
	assert.Equal(t, "gh-12345", reloaded.GitHubId)
	assert.Equal(t, common.RoleAdminUser, reloaded.Role)
	assert.Equal(t, common.UserStatusEnabled, reloaded.Status)
	assert.Equal(t, "vip", reloaded.Group)
}

func TestUpdateUserBindColumnPreservesRestrictiveChange(t *testing.T) {
	truncateTables(t)

	user := createUserBindTestUser(t)
	require.NoError(t, DB.Model(&User{}).Where("id = ?", user.Id).
		Update("status", common.UserStatusDisabled).Error)
	require.NoError(t, UpdateUserBindColumn(user.Id, "wechat_id", "wx-open-id"))

	reloaded, err := GetUserById(user.Id, true)
	require.NoError(t, err)
	assert.Equal(t, "wx-open-id", reloaded.WeChatId)
	assert.Equal(t, common.UserStatusDisabled, reloaded.Status)
}

func TestUpdateUserBindColumnRejectsNonWhitelistedColumns(t *testing.T) {
	truncateTables(t)

	user := createUserBindTestUser(t)
	for _, column := range []string{"role", "status", "group", "quota", "username", "password", "id"} {
		assert.Error(t, UpdateUserBindColumn(user.Id, column, "1"), "column %s must be rejected", column)
	}
	assert.Error(t, UpdateUserBindColumn(user.Id, "github_id; DROP TABLE users", "x"))
	assert.Error(t, UpdateUserBindColumn(0, "github_id", "x"))
}

func TestValidateAndFillRejectsPasswordlessUser(t *testing.T) {
	setupUserUpdateTestState(t)

	require.NoError(t, DB.Create(&User{
		Username: "passwordless-user",
		Password: "",
		Status:   common.UserStatusEnabled,
	}).Error)

	loginUser := User{
		Username: "passwordless-user",
		Password: "NewPassword123",
	}
	err := loginUser.ValidateAndFill()
	require.ErrorIs(t, err, ErrInvalidCredentials)

	var stored User
	require.NoError(t, DB.Where("username = ?", "passwordless-user").First(&stored).Error)
	assert.Empty(t, stored.Password)
}

func TestExactAccountEmailLookup(t *testing.T) {
	for _, dialect := range []string{"sqlite", "mysql", "postgres"} {
		t.Run(dialect, func(t *testing.T) {
			var driver gorm.Dialector = sqlite.Open(":memory:")
			emailType := "varchar(80)"
			switch dialect {
			case "mysql":
				dsn := os.Getenv("TEST_MYSQL_DSN")
				if dsn == "" {
					t.Skip("TEST_MYSQL_DSN is not configured")
				}
				driver = mysql.Open(dsn)
				emailType += " CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci"
			case "postgres":
				dsn := os.Getenv("TEST_POSTGRES_DSN")
				if dsn == "" {
					t.Skip("TEST_POSTGRES_DSN is not configured")
				}
				driver = postgres.Open(dsn)
			}
			db, err := gorm.Open(driver, &gorm.Config{})
			require.NoError(t, err)
			sqlDB, err := db.DB()
			require.NoError(t, err)
			sqlDB.SetMaxOpenConns(1) // Keep the temporary users table on one connection.
			previous := DB
			DB = db
			t.Cleanup(func() { DB = previous; assert.NoError(t, sqlDB.Close()) })
			require.NoError(t, db.Exec("CREATE TEMPORARY TABLE users (id integer primary key, username varchar(20), email "+emailType+", password varchar(256), status integer, deleted_at timestamp null)").Error)
			password := "test-lookup-password"
			hash, err := common.HashAccountPassword(password)
			require.NoError(t, err)
			const domain = "@" + "example.test"
			address := "cafe" + domain
			for i, local := range []string{"café", "cafè"} {
				require.NoError(t, db.Exec("INSERT INTO users (id, email) VALUES (?, ?)", i+1, local+domain).Error)
			}
			lookup := User{Email: address}
			require.ErrorIs(t, lookup.FillUserByEmail(), ErrEmailNotFound)
			require.NoError(t, db.Exec("INSERT INTO users (id, username, email, password, status) VALUES (3, ?, ?, ?, ?)", "member", address, hash, common.UserStatusEnabled).Error)
			require.NoError(t, lookup.FillUserByEmail())
			assert.Equal(t, 3, lookup.Id)
			for _, identifier := range []string{"member", "CAFE" + domain} {
				login := User{Username: identifier, Password: password}
				require.NoError(t, login.ValidateAndFill())
				assert.Equal(t, 3, login.Id)
			}
			require.NoError(t, db.Exec("INSERT INTO users (id, email) VALUES (4, ?)", address).Error)
			require.ErrorIs(t, lookup.FillUserByEmail(), ErrEmailAmbiguous)
			login := User{Username: address, Password: password}
			require.ErrorIs(t, login.ValidateAndFill(), ErrInvalidCredentials)
		})
	}
}

func TestResetUserPasswordByEmailRequiresSingleActiveMatch(t *testing.T) {
	setupUserUpdateTestState(t)

	require.NoError(t, DB.Create(&User{
		Username: "duplicate-1",
		Password: "old-1",
		Email:    "legacy@example.com",
		AffCode:  "dupe1",
		Status:   common.UserStatusEnabled,
	}).Error)
	require.NoError(t, DB.Create(&User{
		Username: "duplicate-2",
		Password: "old-2",
		Email:    "LEGACY@example.com",
		AffCode:  "dupe2",
		Status:   common.UserStatusEnabled,
	}).Error)

	err := ResetUserPasswordByEmail("legacy@example.com", "NewPassword123")
	require.ErrorIs(t, err, ErrEmailAmbiguous)

	var duplicates []User
	require.NoError(t, DB.Where("LOWER(email) = ?", "legacy@example.com").Order("username asc").Find(&duplicates).Error)
	require.Len(t, duplicates, 2)
	assert.Equal(t, "old-1", duplicates[0].Password)
	assert.Equal(t, "old-2", duplicates[1].Password)

	require.NoError(t, DB.Create(&User{
		Username: "unique",
		Password: "old",
		Email:    "unique@example.com",
		AffCode:  "unique",
		Status:   common.UserStatusEnabled,
	}).Error)

	require.NoError(t, ResetUserPasswordByEmail("UNIQUE@example.com", "NewPassword123"))

	var unique User
	require.NoError(t, DB.Where("username = ?", "unique").First(&unique).Error)
	assert.True(t, common.ValidatePasswordAndHash("NewPassword123", unique.Password))

	err = ResetUserPasswordByEmail("missing@example.com", "NewPassword123")
	require.True(t, errors.Is(err, ErrEmailNotFound))
}

func createAccessTokenTestUser(t *testing.T, username string) User {
	t.Helper()
	user := User{
		Username:    username,
		Password:    "unused-password-hash",
		Role:        common.RoleCommonUser,
		Status:      common.UserStatusEnabled,
		Group:       "default",
		AuthVersion: 1,
		AffCode:     username + "-aff",
	}
	require.NoError(t, DB.Create(&user).Error)
	return user
}

func createTestUserAccessToken(t *testing.T, userID int, raw string, expiresAt int64) UserAccessToken {
	t.Helper()
	token := UserAccessToken{Name: raw, TokenHash: AccessTokenFingerprint(raw), TokenHint: AccessTokenHint(raw), ExpiresAt: expiresAt}
	require.NoError(t, token.SetScopes([]string{"profile:read"}))
	require.NoError(t, CreateUserAccessToken(userID, &token, 20))
	return token
}

func TestLegacyAccessTokenRetireAtIsWrittenOnceAndReadOnly(t *testing.T) {
	require.NoError(t, DB.AutoMigrate(&Option{}))
	previous := legacyAccessTokenRetireAt.Load()
	originalMap := common.OptionMap
	common.OptionMap = map[string]string{}
	require.NoError(t, DB.Where(&Option{Key: legacyAccessTokenRetireAtKey}).Delete(&Option{}).Error)
	t.Cleanup(func() {
		legacyAccessTokenRetireAt.Store(previous)
		common.OptionMap = originalMap
		DB.Where(&Option{Key: legacyAccessTokenRetireAtKey}).Delete(&Option{})
	})

	const firstStart = int64(1_800_000_000)
	want := firstStart + 30*24*60*60
	require.NoError(t, EnsureLegacyAccessTokenRetireAt(firstStart))
	assert.Equal(t, want, LegacyAccessTokenRetireAt())

	require.NoError(t, EnsureLegacyAccessTokenRetireAt(firstStart+24*60*60))
	assert.Equal(t, want, LegacyAccessTokenRetireAt())
	var stored Option
	require.NoError(t, DB.Where(&Option{Key: legacyAccessTokenRetireAtKey}).First(&stored).Error)
	assert.Equal(t, strconv.FormatInt(want, 10), stored.Value)

	require.ErrorIs(t, UpdateOption(legacyAccessTokenRetireAtKey, "1"), errLegacyRetireAtReadOnly)
	require.ErrorIs(t, UpdateOptionsBulk(map[string]string{legacyAccessTokenRetireAtKey: "1"}), errLegacyRetireAtReadOnly)
	require.NoError(t, DB.Where(&Option{Key: legacyAccessTokenRetireAtKey}).First(&stored).Error)
	assert.Equal(t, strconv.FormatInt(want, 10), stored.Value)

	require.NoError(t, updateOptionMap(legacyAccessTokenRetireAtKey, stored.Value))
	assert.NotContains(t, common.OptionMap, legacyAccessTokenRetireAtKey)
}

func TestValidateAccessTokenStopsAtLegacyDeadline(t *testing.T) {
	setupUserUpdateTestState(t)
	previous := legacyAccessTokenRetireAt.Load()
	t.Cleanup(func() { legacyAccessTokenRetireAt.Store(previous) })

	user := createAccessTokenTestUser(t, "legacy-deadline-user")
	require.NoError(t, DB.Model(&User{}).Where("id = ?", user.Id).Update("access_token", "legacy-deadline-token").Error)

	legacyAccessTokenRetireAt.Store(time.Now().Add(time.Hour).Unix())
	found, err := ValidateAccessToken("legacy-deadline-token")
	require.NoError(t, err)
	require.NotNil(t, found)
	assert.Equal(t, user.Id, found.Id)

	var userQueries int
	const callbackName = "test:count_legacy_token_queries"
	require.NoError(t, DB.Callback().Query().Before("gorm:query").Register(callbackName, func(tx *gorm.DB) {
		if tx.Statement.Table == "users" {
			userQueries++
		}
	}))
	t.Cleanup(func() { _ = DB.Callback().Query().Remove(callbackName) })

	for _, retireAt := range []int64{time.Now().Add(-time.Second).Unix(), 0} {
		legacyAccessTokenRetireAt.Store(retireAt)
		found, err = ValidateAccessToken("legacy-deadline-token")
		require.ErrorIs(t, err, ErrLegacyAccessTokenRetired)
		assert.Nil(t, found)
	}
	assert.Zero(t, userQueries)
}

func TestUserAccessTokenLimitAndOwnership(t *testing.T) {
	setupUserUpdateTestState(t)
	owner := createAccessTokenTestUser(t, "token-owner")
	other := createAccessTokenTestUser(t, "token-other")

	var first UserAccessToken
	for i := range 20 {
		token := createTestUserAccessToken(t, owner.Id, "nap_limit_"+strconv.Itoa(i), 0)
		if i == 0 {
			first = token
		}
	}
	extra := UserAccessToken{TokenHash: AccessTokenFingerprint("nap_limit_extra")}
	require.ErrorIs(t, CreateUserAccessToken(owner.Id, &extra, 20), ErrAccessTokenLimit)
	var count int64
	require.NoError(t, DB.Model(&UserAccessToken{}).Where("user_id = ?", owner.Id).Count(&count).Error)
	assert.EqualValues(t, 20, count)

	_, err := UpdateUserAccessToken(other.Id, first.Id, "stolen", []string{"profile:read"})
	require.ErrorIs(t, err, ErrAccessTokenNotFound)
	_, err = DeleteUserAccessToken(other.Id, first.Id)
	require.ErrorIs(t, err, ErrAccessTokenNotFound)
	stored, err := GetUserAccessToken(owner.Id, first.Id)
	require.NoError(t, err)
	assert.Equal(t, first.Name, stored.Name)

	assert.Equal(t, first.Scopes, stored.Scopes)

	renamed, err := UpdateUserAccessToken(owner.Id, first.Id, "renamed", nil)
	require.NoError(t, err)
	assert.Equal(t, "renamed", renamed.Name)
	assert.Equal(t, first.Scopes, renamed.Scopes, "a rename keeps the grant")
	regranted, err := UpdateUserAccessToken(owner.Id, first.Id, "regranted", []string{"usage:read"})
	require.NoError(t, err)
	assert.Equal(t, "regranted", regranted.Name)
	assert.Equal(t, []string{"usage:read"}, regranted.GetScopes())
	deleted, err := DeleteUserAccessToken(owner.Id, first.Id)
	require.NoError(t, err)
	assert.Equal(t, first.TokenHash, deleted.TokenHash)
	found, err := FindUserAccessTokenByHash(first.TokenHash)
	require.NoError(t, err)
	assert.Nil(t, found)
}

func TestDisablingUserKeepsAccessTokensAndDeletingRemovesThem(t *testing.T) {
	setupUserUpdateTestState(t)
	user := createAccessTokenTestUser(t, "token-lifecycle-user")
	createTestUserAccessToken(t, user.Id, "nap_lifecycle_one", 0)
	createTestUserAccessToken(t, user.Id, "nap_lifecycle_two", time.Now().Add(time.Hour).Unix())
	countTokens := func() int64 {
		var count int64
		require.NoError(t, DB.Model(&UserAccessToken{}).Where("user_id = ?", user.Id).Count(&count).Error)
		return count
	}

	user.Status = common.UserStatusDisabled
	require.NoError(t, user.Update(false))
	assert.EqualValues(t, 2, countTokens())

	revoked, err := user.Delete()
	require.NoError(t, err)
	assert.EqualValues(t, 2, revoked)
	assert.Zero(t, countTokens())

	hardDeleted := createAccessTokenTestUser(t, "token-hard-delete-user")
	createTestUserAccessToken(t, hardDeleted.Id, "nap_hard_delete", 0)
	revoked, err = hardDeleted.HardDelete()
	require.NoError(t, err)
	assert.EqualValues(t, 1, revoked)
	var remaining int64
	require.NoError(t, DB.Model(&UserAccessToken{}).Where("user_id = ?", hardDeleted.Id).Count(&remaining).Error)
	assert.Zero(t, remaining)
}

func TestValidateAuthSessionWithTxChecksAccessTokenIdentity(t *testing.T) {
	setupUserUpdateTestState(t)
	now := time.Now()

	tests := []struct {
		name    string
		prepare func(user *User, token *UserAccessToken, identity *AuthSessionIdentity)
		wantErr bool
	}{
		{name: "active token", prepare: func(*User, *UserAccessToken, *AuthSessionIdentity) {}},
		{name: "expired token", wantErr: true, prepare: func(_ *User, token *UserAccessToken, _ *AuthSessionIdentity) {
			require.NoError(t, DB.Model(token).Update("expires_at", now.Add(-time.Second).Unix()).Error)
		}},
		{name: "deleted token", wantErr: true, prepare: func(user *User, token *UserAccessToken, _ *AuthSessionIdentity) {
			_, err := DeleteUserAccessToken(user.Id, token.Id)
			require.NoError(t, err)
		}},
		{name: "another user's token", wantErr: true, prepare: func(_ *User, _ *UserAccessToken, identity *AuthSessionIdentity) {
			other := createAccessTokenTestUser(t, "token-identity-other")
			identity.UserID = other.Id
		}},
		{name: "stale auth version", wantErr: true, prepare: func(user *User, _ *UserAccessToken, _ *AuthSessionIdentity) {
			require.NoError(t, DB.Model(user).Update("auth_version", 2).Error)
		}},
		{name: "disabled user", wantErr: true, prepare: func(user *User, _ *UserAccessToken, _ *AuthSessionIdentity) {
			require.NoError(t, DB.Model(user).Update("status", common.UserStatusDisabled).Error)
		}},
		{name: "unexpected session version", wantErr: true, prepare: func(_ *User, _ *UserAccessToken, identity *AuthSessionIdentity) {
			identity.SessionVersion = 2
		}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			require.NoError(t, DB.Exec("DELETE FROM user_access_tokens").Error)
			require.NoError(t, DB.Exec("DELETE FROM users").Error)
			user := createAccessTokenTestUser(t, "token-identity-user")
			token := createTestUserAccessToken(t, user.Id, "nap_identity_token", now.Add(time.Hour).Unix())
			identity := AuthSessionIdentity{
				UserID: user.Id, SessionID: AccessTokenSessionID(token.Id),
				UserAuthVersion: 1, SessionVersion: AccessTokenSessionVersion,
			}
			tt.prepare(&user, &token, &identity)

			txErr := DB.Transaction(func(tx *gorm.DB) error { return ValidateAuthSessionWithTx(tx, identity) })
			plainErr := ValidateAccessTokenIdentity(identity)
			if !tt.wantErr {
				assert.NoError(t, txErr)
				assert.NoError(t, plainErr)
				return
			}
			assert.ErrorIs(t, txErr, ErrUserSessionInactive)
			assert.ErrorIs(t, plainErr, ErrUserSessionInactive)
		})
	}
}

// openIdentityVerificationTestDB opens an isolated prefixed database for the
// identity verification schema tests. MySQL, PostgreSQL and SQLite all use the
// same prefix so the tests can run against shared external instances.
func openIdentityVerificationTestDB(t *testing.T, dialect string) *gorm.DB {
	t.Helper()
	var driver gorm.Dialector
	switch dialect {
	case "mysql":
		dsn := os.Getenv("TEST_MYSQL_DSN")
		if dsn == "" {
			t.Skip("TEST_MYSQL_DSN is not configured")
		}
		driver = mysql.Open(dsn)
	case "postgres":
		dsn := os.Getenv("TEST_POSTGRES_DSN")
		if dsn == "" {
			t.Skip("TEST_POSTGRES_DSN is not configured")
		}
		driver = postgres.Open(dsn)
	default:
		driver = sqlite.Open(":memory:")
	}
	db, err := gorm.Open(driver, &gorm.Config{
		NamingStrategy: schema.NamingStrategy{TablePrefix: "identity_verify_test_"},
	})
	require.NoError(t, err)
	previous, previousType := DB, common.MainDatabaseType()
	common.SetMainDatabaseType(map[string]common.DatabaseType{
		"sqlite": common.DatabaseTypeSQLite, "mysql": common.DatabaseTypeMySQL, "postgres": common.DatabaseTypePostgreSQL,
	}[dialect])
	initCol()
	sqlDB, err := db.DB()
	require.NoError(t, err)
	if dialect == "sqlite" {
		sqlDB.SetMaxOpenConns(1)
	}
	t.Cleanup(func() {
		_ = db.Migrator().DropTable(&SupportTicketRead{}, &SupportTicketMessage{}, &SupportTicket{}, &SupportTicketReplyTemplate{})
		_ = db.Migrator().DropTable(&IdentityBindingKey{}, &IdentityBinding{}, &IdentityVerification{}, &IdentityVerificationRequest{}, &AccountBan{}, &User{})
		_ = sqlDB.Close()
		DB = previous
		common.SetMainDatabaseType(previousType)
		initCol()
	})
	DB = db
	require.NoError(t, db.Migrator().DropTable(&IdentityBindingKey{}, &IdentityBinding{}, &IdentityVerification{}, &IdentityVerificationRequest{}, &AccountBan{}, &User{}))
	return db
}

func TestIdentityVerificationUniquenessAndReset(t *testing.T) {
	for _, dialect := range []string{"sqlite", "mysql", "postgres"} {
		t.Run(dialect, func(t *testing.T) {
			db := openIdentityVerificationTestDB(t, dialect)
			require.NoError(t, db.AutoMigrate(&User{}, &IdentityVerification{}, &IdentityBinding{}, &IdentityBindingKey{}))
			// Second migration must be a no-op on an existing schema.
			require.NoError(t, db.AutoMigrate(&User{}, &IdentityVerification{}, &IdentityBinding{}, &IdentityBindingKey{}))

			first := User{Username: "verified-owner", Password: "password-placeholder", Status: common.UserStatusEnabled, AffCode: "identity-owner"}
			second := User{Username: "second-user", Password: "password-placeholder", Status: common.UserStatusEnabled, AffCode: "identity-second"}
			third := User{Username: "third-user", Password: "password-placeholder", Status: common.UserStatusEnabled, AffCode: "identity-third"}
			enterpriseUser := User{Username: "enterprise-owner", Password: "password-placeholder", Status: common.UserStatusEnabled, AffCode: "identity-enterprise"}
			require.NoError(t, db.Create(&first).Error)
			require.NoError(t, db.Create(&second).Error)
			require.NoError(t, db.Create(&third).Error)
			require.NoError(t, db.Create(&enterpriseUser).Error)
			require.False(t, second.ToBaseUser().IdentityVerified)

			idHash := common.GenerateHMAC("identity-verification-model-test")
			require.NoError(t, db.Transaction(func(tx *gorm.DB) error {
				return CreateVerifiedIdentityWithTx(tx, &IdentityVerification{
					UserId: first.Id, NameMasked: "张*", IdNumberMasked: "110***********002X",
					IdNumberHash: &idHash, Provider: "test", VerifiedAt: common.GetTimestamp(),
				})
			}))
			var reloaded User
			require.NoError(t, db.First(&reloaded, first.Id).Error)
			assert.Equal(t, IdentityStatusVerified, reloaded.IdentityVerified)
			owner, err := IdentityHashLinkOwner(idHash)
			require.NoError(t, err)
			assert.Equal(t, first.Id, owner)

			// The same identity cannot be linked to a second account.
			err = db.Transaction(func(tx *gorm.DB) error {
				return CreateVerifiedIdentityWithTx(tx, &IdentityVerification{
					UserId: second.Id, IdNumberHash: &idHash,
				})
			})
			require.Error(t, err)
			var secondReloaded User
			require.NoError(t, db.First(&secondReloaded, second.Id).Error)
			assert.Equal(t, IdentityStatusUnverified, secondReloaded.IdentityVerified)

			// An enterprise credit code is deduplicated through its own unique
			// index and cannot be linked to a second account either.
			creditHash := common.GenerateHMAC("identity-credit-code-model-test")
			require.NoError(t, db.Transaction(func(tx *gorm.DB) error {
				return CreateVerifiedIdentityWithTx(tx, &IdentityVerification{
					UserId: enterpriseUser.Id, VerificationType: "enterprise",
					EnterpriseNameMasked: "示例******", CreditCodeMasked: "9135**********0Y43",
					CreditCodeHash: &creditHash, VerifiedAt: common.GetTimestamp(),
				})
			}))
			creditOwner, err := CreditCodeLinkOwner(creditHash)
			require.NoError(t, err)
			assert.Equal(t, enterpriseUser.Id, creditOwner)
			err = db.Transaction(func(tx *gorm.DB) error {
				return CreateVerifiedIdentityWithTx(tx, &IdentityVerification{
					UserId: second.Id, VerificationType: "enterprise", CreditCodeHash: &creditHash,
				})
			})
			require.Error(t, err)

			// Rows without a verified identity keep a NULL hash and must not
			// collide with each other under the unique index.
			require.NoError(t, db.Transaction(func(tx *gorm.DB) error {
				_, err := EnsureIdentityVerificationWithTx(tx, second.Id)
				return err
			}))
			require.NoError(t, db.Transaction(func(tx *gorm.DB) error {
				_, err := EnsureIdentityVerificationWithTx(tx, third.Id)
				return err
			}))

			require.NoError(t, db.Transaction(func(tx *gorm.DB) error {
				return ResetIdentityVerificationWithTx(tx, first.Id)
			}))
			owner, err = IdentityHashLinkOwner(idHash)
			require.NoError(t, err)
			assert.Equal(t, first.Id, owner)
			require.NoError(t, db.First(&reloaded, first.Id).Error)
			assert.Equal(t, IdentityStatusUnverified, reloaded.IdentityVerified)
			record, err := GetIdentityVerification(first.Id)
			require.NoError(t, err)
			require.NotNil(t, record)
			assert.Equal(t, IdentityStatusUnverified, record.Status)

			require.ErrorIs(t, db.Transaction(func(tx *gorm.DB) error {
				candidate, err := EnsureIdentityVerificationWithTx(tx, third.Id)
				if err != nil {
					return err
				}
				candidate.IdNumberHash = &idHash
				return SaveIdentityVerificationWithTx(tx, candidate, true)
			}), ErrIdentityBindingConflict)
			owner, err = IdentityHashLinkOwner(idHash)
			require.NoError(t, err)
			assert.Equal(t, first.Id, owner)
			require.NoError(t, db.Transaction(func(tx *gorm.DB) error {
				return retainDeletedUserIdentity(tx, first.Id)
			}))
			owner, err = IdentityHashLinkOwner(idHash)
			require.NoError(t, err)
			assert.Equal(t, -1, owner)

			// A registration transaction and an account verification compete for
			// the same previously unbound identity.
			racingHash := common.GenerateHMAC("identity-registration-race")
			register := User{Username: "concurrent-registration", AffCode: "concurrent-signup"}
			start := make(chan struct{})
			results := make(chan error, 2)
			go func() {
				<-start
				results <- db.Transaction(func(tx *gorm.DB) error {
					if err := tx.Create(&register).Error; err != nil {
						return err
					}
					return CreateVerifiedIdentityWithTx(tx, &IdentityVerification{UserId: register.Id, IdNumberHash: &racingHash})
				})
			}()
			go func() {
				<-start
				results <- db.Transaction(func(tx *gorm.DB) error {
					record, err := EnsureIdentityVerificationWithTx(tx, third.Id)
					if err != nil {
						return err
					}
					record.IdNumberHash = &racingHash
					return SaveIdentityVerificationWithTx(tx, record, true)
				})
			}()
			close(start)
			firstErr, secondErr := <-results, <-results
			if firstErr == nil {
				require.ErrorIs(t, secondErr, ErrIdentityBindingConflict)
			} else {
				require.NoError(t, secondErr)
				require.ErrorIs(t, firstErr, ErrIdentityBindingConflict)
			}
			owner, err = IdentityHashLinkOwner(racingHash)
			require.NoError(t, err)
			var registrationCount int64
			require.NoError(t, db.Model(&User{}).Where("username = ?", register.Username).Count(&registrationCount).Error)
			if owner == third.Id {
				assert.Zero(t, registrationCount)
			} else {
				assert.Equal(t, register.Id, owner)
				assert.EqualValues(t, 1, registrationCount)
			}
		})
	}
}

func TestIdentityVerificationMigrationUpgrade(t *testing.T) {
	for _, dialect := range []string{"sqlite", "mysql", "postgres"} {
		t.Run(dialect, func(t *testing.T) {
			db := openIdentityVerificationTestDB(t, dialect)
			require.NoError(t, db.AutoMigrate(&User{}, &IdentityVerification{}))
			legacy := User{Username: "legacy-user", Password: "password-placeholder", Status: common.UserStatusDisabled, IdentityVerified: IdentityStatusVerified}
			require.NoError(t, db.Create(&legacy).Error)
			idHash := common.GenerateHMAC("identity-verification-upgrade-test")
			deletedHash := common.GenerateHMAC("identity-verification-upgrade-deleted")
			require.NoError(t, db.Create(&[]IdentityVerification{
				{UserId: legacy.Id, Status: IdentityStatusVerified, IdNumberHash: &idHash, VerifiedAt: common.GetTimestamp()},
				{UserId: legacy.Id + 1, Status: IdentityStatusVerified, CreditCodeHash: &deletedHash, VerifiedAt: common.GetTimestamp()},
			}).Error)
			for range 2 {
				require.NoError(t, db.AutoMigrate(&User{}, &IdentityVerification{}, &IdentityBinding{}, &IdentityBindingKey{}, &IdentityVerificationRequest{}, &AccountBan{}))
				require.NoError(t, MigrateIdentityBindings(db))
			}
			var persisted User
			require.NoError(t, db.First(&persisted, legacy.Id).Error)
			assert.Equal(t, common.UserStatusDisabled, persisted.Status)
			assert.Equal(t, IdentityStatusVerified, persisted.IdentityVerified)
			assert.Zero(t, persisted.RequireIdentityID)
			assert.ErrorIs(t, ConfirmIdentityBindingKey("confirmed", false), ErrIdentityKeyUnconfirmed)
			require.NoError(t, ConfirmIdentityBindingKey("confirmed", true))
			require.NoError(t, ConfirmIdentityBindingKey("confirmed", false))
			assert.ErrorIs(t, ConfirmIdentityBindingKey("different", true), ErrIdentityKeyUnconfirmed)
			owner, err := IdentityHashLinkOwner(idHash)
			require.NoError(t, err)
			assert.Equal(t, legacy.Id, owner)
			owner, err = CreditCodeLinkOwner(deletedHash)
			require.NoError(t, err)
			assert.Equal(t, -1, owner)
			deleted, err := GetIdentityVerification(legacy.Id + 1)
			require.NoError(t, err)
			assert.Nil(t, deleted)
		})
	}
}

func TestAccountRestrictionsDatabaseMatrix(t *testing.T) {
	for _, dialect := range []string{"sqlite", "mysql", "postgres"} {
		t.Run(dialect, func(t *testing.T) {
			db := openIdentityVerificationTestDB(t, dialect)
			for range 2 {
				require.NoError(t, db.AutoMigrate(&User{}, &IdentityVerification{}, &IdentityBinding{}, &IdentityVerificationRequest{}, &AccountBan{}))
				require.NoError(t, MigrateSupportTickets(db))
				require.NoError(t, MigrateIdentityBindings(db))
			}
			var version string
			versionQuery := "SELECT version()"
			if dialect == "sqlite" {
				versionQuery = "SELECT sqlite_version()"
			}
			require.NoError(t, db.Raw(versionQuery).Scan(&version).Error)
			t.Log(version)
			users := []User{
				{Username: "appealing", AffCode: "appealing"},
				{Username: "unverified", AffCode: "unverified"},
				{Username: "enterprise", AffCode: "enterprise"},
				{Username: "admin", AffCode: "admin", Role: common.RoleAdminUser},
				{Username: "legacy-disabled", AffCode: "disabled", Status: common.UserStatusDisabled},
			}
			require.NoError(t, db.Create(&users).Error)
			target, other, enterprise, admin, disabled := users[0], users[1], users[2], users[3], users[4]
			creditHash := common.GenerateHMAC("restriction-enterprise-fixture")
			require.NoError(t, db.Transaction(func(tx *gorm.DB) error {
				return CreateVerifiedIdentityWithTx(tx, &IdentityVerification{UserId: enterprise.Id, CreditCodeHash: &creditHash})
			}))
			preview, err := CountIdentityVerificationTargets()
			require.NoError(t, err)
			require.EqualValues(t, 2, preview)
			_, err = RequirePersonalIdentity(admin.Id, admin.Role, 0, "root-only")
			require.ErrorIs(t, err, ErrAccountRestrictionConflict)
			_, err = RequirePersonalIdentity(admin.Id, admin.Role, enterprise.Id, "ordinary-only")
			require.ErrorIs(t, err, ErrAccountRestrictionConflict)
			request, err := RequirePersonalIdentity(admin.Id, common.RoleRootUser, 0, "sitewide")
			require.NoError(t, err)
			require.EqualValues(t, 2, request.Affected)
			retry, err := RequirePersonalIdentity(admin.Id, common.RoleRootUser, 0, "sitewide")
			require.NoError(t, err)
			assert.Equal(t, request, retry)
			for _, excluded := range []User{enterprise, admin, disabled} {
				access, err := ReadAccountAccess(excluded.Id)
				require.NoError(t, err)
				assert.Zero(t, access.RequireIdentityID)
				assert.Equal(t, excluded.Status, access.Status)
			}
			stale, err := ReadAccountAccess(target.Id)
			require.NoError(t, err)
			require.Equal(t, request.ID, stale.RequireIdentityID)
			next, err := RequirePersonalIdentity(admin.Id, admin.Role, target.Id, "repeat")
			require.NoError(t, err)
			require.NotEqual(t, request.ID, next.ID)
			require.ErrorIs(t, db.Transaction(func(tx *gorm.DB) error {
				return CompletePersonalIdentity(tx, stale)
			}), ErrAccountRestrictionConflict)

			ban, err := BanAccount(target.Id, admin.Role, "Policy violation")
			require.NoError(t, err)
			access, err := ReadAccountAccess(target.Id)
			require.NoError(t, err)
			require.Equal(t, next.ID, access.RequireIdentityID)
			require.Equal(t, ban.ID, access.ActiveBanID)
			_, err = CreateAccountAppeal(other.Id, common.RoleCommonUser, ban.ID, access.AccountAccessVersion, "Review", "Please review the suspension.")
			require.ErrorIs(t, err, ErrAccountRestrictionConflict)
			ticketID, err := CreateAccountAppeal(target.Id, common.RoleCommonUser, ban.ID, access.AccountAccessVersion, "Review", "Please review the suspension.")
			require.NoError(t, err)
			repeated, err := CreateAccountAppeal(target.Id, common.RoleCommonUser, ban.ID, access.AccountAccessVersion, "Another appeal", "Another message")
			require.NoError(t, err)
			assert.Equal(t, ticketID, repeated)
			_, err = GetSupportTicket(db, ticketID, other.Id, false)
			require.ErrorIs(t, err, ErrSupportTicketNotFound)
			closed := SupportTicketStatusClosed
			require.NoError(t, UpdateSupportTicket(db, ticketID, SupportTicketUpdate{Status: &closed}, true, admin.Id))
			afterClosure, err := ReadAccountAccess(target.Id)
			require.NoError(t, err)
			assert.Equal(t, access.ActiveBanID, afterClosure.ActiveBanID)
			require.Error(t, DecideAccountAppeal(admin.Id, common.RoleCommonUser, ticketID, "approved", "Approval outside management scope"))

			decisions := make(chan error, 2)
			start := make(chan struct{})
			for range 2 {
				go func() {
					<-start
					decisions <- DecideAccountAppeal(admin.Id, admin.Role, ticketID, "approved", "Appeal accepted")
				}()
			}
			close(start)
			outcomes := []error{<-decisions, <-decisions}
			assert.ElementsMatch(t, []error{nil, ErrAccountRestrictionConflict}, outcomes)
			afterAppeal, err := ReadAccountAccess(target.Id)
			require.NoError(t, err)
			assert.Zero(t, afterAppeal.ActiveBanID)
			assert.Equal(t, next.ID, afterAppeal.RequireIdentityID)
			assert.Equal(t, access.AccountAccessVersion, afterAppeal.AccountAccessVersion)

			newBan, err := BanAccount(target.Id, admin.Role, "Later violation")
			require.NoError(t, err)
			require.ErrorIs(t, DecideAccountAppeal(admin.Id, admin.Role, ticketID, "approved", "Replay"), ErrAccountRestrictionConflict)
			afterReban, err := ReadAccountAccess(target.Id)
			require.NoError(t, err)
			require.NoError(t, db.Transaction(func(tx *gorm.DB) error {
				return CompletePersonalIdentity(tx, afterReban)
			}))
			afterIdentity, err := ReadAccountAccess(target.Id)
			require.NoError(t, err)
			assert.Equal(t, newBan.ID, afterIdentity.ActiveBanID)
			assert.Zero(t, afterIdentity.RequireIdentityID)
			assert.Equal(t, afterReban.AccountAccessVersion, afterIdentity.AccountAccessVersion)
			require.NoError(t, ReleaseAccountBan(target.Id, admin.Role, newBan.ID))
			allowed, err := ReadAccountAccess(target.Id)
			require.NoError(t, err)
			assert.True(t, allowed.AccountAccessAllowed())
			assert.Greater(t, allowed.AccountAccessVersion, afterIdentity.AccountAccessVersion)

			pendingIdentity, err := RequirePersonalIdentity(admin.Id, admin.Role, disabled.Id, "disabled-account")
			require.NoError(t, err)
			disabledAccess, err := ReadAccountAccess(disabled.Id)
			require.NoError(t, err)
			assert.Equal(t, common.UserStatusDisabled, disabledAccess.Status)
			assert.Equal(t, pendingIdentity.ID, disabledAccess.RequireIdentityID)
			converted, err := BanAccount(disabled.Id, admin.Role, "Legacy restriction")
			require.NoError(t, err)
			convertedAccess, err := ReadAccountAccess(disabled.Id)
			require.NoError(t, err)
			require.Equal(t, common.UserStatusEnabled, convertedAccess.Status)
			rejectedTicket, err := CreateAccountAppeal(disabled.Id, common.RoleCommonUser, converted.ID, convertedAccess.AccountAccessVersion, "Review", "Please reconsider.")
			require.NoError(t, err)
			require.NoError(t, DecideAccountAppeal(admin.Id, admin.Role, rejectedTicket, "rejected", "Restriction upheld."))
			rejectedAccess, err := ReadAccountAccess(disabled.Id)
			require.NoError(t, err)
			assert.Equal(t, converted.ID, rejectedAccess.ActiveBanID)
			detail, err := GetSupportTicket(db, rejectedTicket, disabled.Id, false)
			require.NoError(t, err)
			require.NotNil(t, detail.Appeal)
			assert.Equal(t, "rejected", detail.Appeal.Decision)
			assert.Equal(t, "Restriction upheld.", detail.Appeal.DecisionNote)

			rollback := errors.New("failed to store the final affected count")
			require.NoError(t, db.Callback().Update().Before("gorm:update").Register("test:fail_identity_request", func(tx *gorm.DB) {
				if tx.Statement.Model != nil && tx.Statement.Schema != nil && tx.Statement.Schema.Name == "IdentityVerificationRequest" {
					_ = tx.AddError(rollback)
				}
			}))
			_, err = RequirePersonalIdentity(admin.Id, common.RoleRootUser, 0, "batch-rollback")
			require.ErrorIs(t, err, rollback)
			require.NoError(t, db.Callback().Update().Remove("test:fail_identity_request"))
			_, err = FindIdentityRequirement(admin.Id, 0, "batch-rollback")
			require.ErrorIs(t, err, gorm.ErrRecordNotFound)
			accessAfterRollback, err := ReadAccountAccess(target.Id)
			require.NoError(t, err)
			assert.Equal(t, allowed.RequireIdentityID, accessAfterRollback.RequireIdentityID)
			assert.Equal(t, allowed.AccountAccessVersion, accessAfterRollback.AccountAccessVersion)

			pending, err := ReadAccountAccess(other.Id)
			require.NoError(t, err)
			require.Equal(t, request.ID, pending.RequireIdentityID)
			require.ErrorIs(t, CancelPersonalIdentityRequirement(other.Id, common.RoleCommonUser, request.ID), ErrAccountRestrictionConflict)
			require.ErrorIs(t, CancelPersonalIdentityRequirement(other.Id, admin.Role, next.ID), ErrAccountRestrictionConflict)
			require.NoError(t, CancelPersonalIdentityRequirement(other.Id, admin.Role, request.ID))
			cancelled, err := ReadAccountAccess(other.Id)
			require.NoError(t, err)
			assert.True(t, cancelled.AccountAccessAllowed())
			assert.Greater(t, cancelled.AccountAccessVersion, pending.AccountAccessVersion)
			require.ErrorIs(t, db.Transaction(func(tx *gorm.DB) error {
				return CompletePersonalIdentity(tx, pending)
			}), ErrAccountRestrictionConflict)
			require.ErrorIs(t, CancelPersonalIdentityRequirement(other.Id, admin.Role, request.ID), ErrAccountRestrictionConflict)

			require.NoError(t, CancelPersonalIdentityRequirement(disabled.Id, admin.Role, pendingIdentity.ID))
			stillBanned, err := ReadAccountAccess(disabled.Id)
			require.NoError(t, err)
			assert.Equal(t, converted.ID, stillBanned.ActiveBanID)
			assert.Zero(t, stillBanned.RequireIdentityID)
			assert.False(t, stillBanned.AccountAccessAllowed())

			require.NoError(t, db.Model(&User{}).Where("id = ?", target.Id).Update("identity_verified", IdentityStatusVerified).Error)
			reverification, err := RequirePersonalIdentity(admin.Id, admin.Role, target.Id, "verified-account")
			require.NoError(t, err)
			require.ErrorIs(t, CancelPersonalIdentityRequirement(target.Id, admin.Role, reverification.ID), ErrAccountRestrictionConflict)
			stillRequired, err := ReadAccountAccess(target.Id)
			require.NoError(t, err)
			assert.Equal(t, reverification.ID, stillRequired.RequireIdentityID)
		})
	}
}
