/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as published by
the Free Software Foundation, either version 3 of the License, or
(at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/
package controller

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/relaykit/types"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/setting"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

func TestUpdateTeamMemberCapabilitiesCanPreserveOrRemoveExistingGrants(t *testing.T) {
	caller := &model.TeamMember{
		Role:         model.TeamRoleAdmin,
		Capabilities: `["manage_members"]`,
	}
	target := &model.TeamMember{
		Role:         model.TeamRoleMember,
		Capabilities: `["view_usage","manage_keys"]`,
	}
	runtime := &model.TeamRuntime{Member: caller}
	err := updateMemberFields(runtime, target, &UpdateTeamMemberRequest{
		Capabilities: []string{model.TeamCapabilityViewUsage, model.TeamCapabilityManageKeys},
	})
	require.NoError(t, err)
	assert.Equal(t, `["view_usage","manage_keys"]`, target.Capabilities)

	err = updateMemberFields(runtime, target, &UpdateTeamMemberRequest{
		Capabilities: []string{model.TeamCapabilityViewUsage},
	})
	require.NoError(t, err)
	assert.Equal(t, `["view_usage"]`, target.Capabilities)

	err = updateMemberFields(runtime, target, &UpdateTeamMemberRequest{
		Capabilities: []string{model.TeamCapabilityManageBilling},
	})
	require.Error(t, err)
	assert.Equal(t, `["view_usage"]`, target.Capabilities)
}

func TestTeamKeyCreationAndUsageDatabaseMatrix(t *testing.T) {
	require.NoError(t, i18n.Init())
	for _, dialect := range []string{"sqlite", "mysql", "postgres"} {
		t.Run(dialect, func(t *testing.T) {
			var db *gorm.DB
			if dialect == "sqlite" {
				db = openTokenControllerTestDB(t)
			} else {
				envKey := "TEST_" + strings.ToUpper(dialect) + "_DSN"
				dsn := os.Getenv(envKey)
				if dsn == "" {
					t.Skipf("%s is not configured", envKey)
				}
				db, _ = openTokenControllerExternalDB(t, dialect, dsn)
			}
			tables := []any{&model.Token{}, &model.User{}, &model.Team{}, &model.TeamMember{}, &model.TeamPlan{},
				&model.TeamSeat{}, &model.TeamSubscription{}, &model.TeamQuotaAccount{}, &model.TeamAuditLog{},
				&model.TeamQuotaLedger{}, &model.TeamUsageRecord{}, &model.SystemTask{}, &model.AccountBan{}}
			if dialect != "sqlite" {
				for _, table := range tables {
					if db.Migrator().HasTable(table) {
						t.Skip("team key tests require a dedicated empty database")
					}
				}
				t.Cleanup(func() { assert.NoError(t, db.Migrator().DropTable(tables...)) })
			}
			require.NoError(t, db.AutoMigrate(tables...))
			var version string
			versionQuery := "SELECT version()"
			if dialect == "sqlite" {
				versionQuery = "SELECT sqlite_version()"
			}
			require.NoError(t, db.Raw(versionQuery).Scan(&version).Error)
			t.Logf("database version %s", version)
			t.Setenv("LOG_SQL_DSN", "")
			wasMaster := common.IsMasterNode
			common.IsMasterNode = false
			t.Cleanup(func() { common.IsMasterNode = wasMaster })
			require.NoError(t, model.InitLogDB())
			previousAuto := setting.AutoGroups2JsonString()
			require.NoError(t, setting.UpdateAutoGroupsByJsonString(`["outside","default"]`))
			t.Cleanup(func() { require.NoError(t, setting.UpdateAutoGroupsByJsonString(previousAuto)) })

			owner := model.User{Username: "team-key-owner", Group: "default", Role: common.RoleCommonUser,
				Status: common.UserStatusEnabled, Quota: 12345, UsedQuota: 67, AffCode: "keyowner"}
			require.NoError(t, db.Create(&owner).Error)
			team, err := model.CreateTeamWithOwner(owner.Id, "Key fixtures")
			require.NoError(t, err)
			member, err := model.GetTeamMemberByUserId(owner.Id)
			require.NoError(t, err)
			plan := model.TeamPlan{Title: "Key plan", GroupRatios: `{"default":1,"premium":2}`, QuotaPerSeat: 100, MaxKeysPerMember: 2}
			require.NoError(t, plan.Insert())
			snapshot, err := model.NewTeamBenefitsSnapshot(&plan)
			require.NoError(t, err)
			snapshotJSON, err := snapshot.Marshal()
			require.NoError(t, err)
			now := common.GetTimestamp()
			sub := model.TeamSubscription{TeamId: team.Id, PlanId: plan.Id, Status: model.TeamSubscriptionStatusActive,
				SeatCount: 1, CycleStart: now - 1, CycleEnd: now + 3600, EndTime: now + 3600, BenefitsSnapshot: snapshotJSON}
			require.NoError(t, db.Create(&sub).Error)
			seat := model.TeamSeat{TeamId: team.Id, SubscriptionId: sub.Id, SeatIndex: 1,
				Status: model.TeamSeatStatusAvailable, StartTime: now - 1, EndTime: now + 3600}
			require.NoError(t, db.Create(&seat).Error)
			require.NoError(t, model.AssignSeatToMember(team.Id, member.Id, seat.Id, owner.Id))
			t.Cleanup(func() { model.InvalidateTeamRuntimeCache(owner.Id) })

			router := gin.New()
			router.POST("/team/tokens", func(c *gin.Context) { c.Set("id", owner.Id) }, CreateTeamToken)
			router.GET("/usage", middleware.TokenAuthReadOnly(), GetTokenUsage)
			router.GET("/v1/models", middleware.TokenAuth(), func(c *gin.Context) { c.Status(http.StatusOK) })
			create := func(body string) (*httptest.ResponseRecorder, *model.Token, string, bool) {
				t.Helper()
				request := httptest.NewRequest(http.MethodPost, "/team/tokens", strings.NewReader(body))
				response := httptest.NewRecorder()
				router.ServeHTTP(response, request)
				var result struct {
					Success bool `json:"success"`
					Data    struct {
						Token *model.Token `json:"token"`
						Key   string       `json:"key"`
					} `json:"data"`
				}
				require.NoError(t, common.Unmarshal(response.Body.Bytes(), &result))
				return response, result.Data.Token, result.Data.Key, result.Success
			}
			usage := func(key, addr string) *httptest.ResponseRecorder {
				request := httptest.NewRequest(http.MethodGet, "/usage", nil)
				request.RemoteAddr = addr
				request.Header.Set("Authorization", "Bearer sk-"+key)
				response := httptest.NewRecorder()
				router.ServeHTTP(response, request)
				return response
			}
			_, _, _, ok := create(fmt.Sprintf(`{"owner_user_id":%d,"name":"invalid Auto","group":"auto","auto_groups":["outside"]}`, owner.Id))
			require.False(t, ok)
			_, legacy, legacyKey, ok := create(fmt.Sprintf(`{"owner_user_id":%d,"name":"legacy","group":"default","model_limits":["test-model"]}`, owner.Id))
			require.True(t, ok)
			assert.True(t, legacy.UnlimitedQuota)
			assert.EqualValues(t, -1, legacy.ExpiredTime)
			assert.True(t, legacy.ModelLimitsEnabled)
			legacyUsage := usage(legacyKey, "203.0.113.7:4321")
			require.Equal(t, http.StatusOK, legacyUsage.Code, legacyUsage.Body.String())
			assert.NotContains(t, legacyUsage.Body.String(), `"team_quota"`)
			assert.NotContains(t, legacyUsage.Body.String(), `"user_quota"`)
			useKey := func() int {
				request := httptest.NewRequest(http.MethodGet, "/v1/models", nil)
				request.Header.Set("Authorization", "Bearer sk-"+legacyKey)
				response := httptest.NewRecorder()
				router.ServeHTTP(response, request)
				return response.Code
			}
			assert.Equal(t, http.StatusOK, useKey())
			ban, err := model.BanAccount(owner.Id, common.RoleAdminUser, "Policy violation")
			require.NoError(t, err)
			assert.Equal(t, http.StatusForbidden, useKey())
			assert.Equal(t, http.StatusForbidden, usage(legacyKey, "203.0.113.7:4321").Code)
			require.NoError(t, model.ReleaseAccountBan(owner.Id, common.RoleAdminUser, ban.ID))
			assert.Equal(t, http.StatusOK, useKey())

			expires := now + 1800
			response, created, key, ok := create(fmt.Sprintf(`{"owner_user_id":%d,"name":"limited","group":"auto","auto_groups":["premium","default"],"cross_group_retry":true,"expired_time":%d,"unlimited_quota":false,"remain_quota":50,"allow_ips":"203.0.113.0/24","allow_team_quota_query":true}`, owner.Id, expires))
			require.True(t, ok, response.Body.String())
			require.NotEmpty(t, key)
			assert.Equal(t, "no-store", response.Header().Get("Cache-Control"))
			assert.Equal(t, model.MaskTokenKey(key), created.Key)
			stored, err := model.GetTokenById(created.Id)
			require.NoError(t, err)
			groups, err := stored.GetAutoGroups()
			require.NoError(t, err)
			assert.Equal(t, []string{"premium", "default"}, groups)
			assert.True(t, stored.CrossGroupRetry)
			assert.Equal(t, expires, stored.ExpiredTime)
			assert.False(t, stored.UnlimitedQuota)
			_, _, _, ok = create(fmt.Sprintf(`{"owner_user_id":%d,"name":"over limit","group":"default"}`, owner.Id))
			assert.False(t, ok)

			billingContext, _ := gin.CreateTestContext(httptest.NewRecorder())
			billingContext.Request = httptest.NewRequest(http.MethodPost, "/v1/chat/completions", nil)
			info := relaycommon.RelayInfo{RequestId: "team-key-billing", UserId: owner.Id, TokenId: stored.Id,
				TokenKey: key, TeamId: team.Id, TeamMemberId: member.Id, TeamSeatId: seat.Id, UsingGroup: "default"}
			session, apiErr := service.NewBillingSession(billingContext, &info, 30)
			require.Nil(t, apiErr)
			_, errOverLimit := service.NewBillingSession(billingContext, &relaycommon.RelayInfo{
				RequestId: "team-key-overlimit", UserId: owner.Id, TokenId: stored.Id,
				TokenKey: key, TeamId: team.Id, TeamMemberId: member.Id, TeamSeatId: seat.Id, UsingGroup: "default",
			}, 21)
			require.NotNil(t, errOverLimit)
			assert.Equal(t, types.ErrorCodePreConsumeTokenQuotaFailed, errOverLimit.GetErrorCode())
			require.NoError(t, session.Settle(10))
			stored, err = model.GetTokenById(stored.Id)
			require.NoError(t, err)
			assert.Equal(t, 40, stored.RemainQuota)
			assert.Equal(t, 10, stored.UsedQuota)
			assert.Equal(t, 12345, owner.Quota)
			var currentUser model.User
			require.NoError(t, db.First(&currentUser, owner.Id).Error)
			assert.Equal(t, owner.Quota, currentUser.Quota)
			assert.Equal(t, owner.UsedQuota, currentUser.UsedQuota)
			assert.Equal(t, http.StatusForbidden, usage(key, "198.51.100.7:4321").Code)
			allowed := usage(key, "203.0.113.7:4321")
			require.Equal(t, http.StatusOK, allowed.Code, allowed.Body.String())
			assert.Contains(t, allowed.Body.String(), `"team_quota":{"total_available":90,"total_used":10}`)
			assert.NotContains(t, allowed.Body.String(), `"user_quota"`)
			require.NoError(t, db.Model(stored).Update("expired_time", now-1).Error)
			assert.Equal(t, http.StatusUnauthorized, usage(key, "203.0.113.7:4321").Code)
			require.NoError(t, model.RevokeTeamToken(team.Id, legacy.Id, owner.Id, true))
			assert.Equal(t, http.StatusUnauthorized, usage(legacyKey, "203.0.113.7:4321").Code)
		})
	}
}
