package router

import (
	"go/ast"
	"go/parser"
	"go/token"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strconv"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/service/authz"
	"github.com/QuantumNous/new-api/setting/console_setting"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// accessTokenExemptRoutes are /api routes that never reach dashboard
// authentication, so a personal access token has no rule to satisfy there.
var accessTokenExemptRoutes = []string{
	// Anonymous pages and setup.
	"GET /api/setup",
	"POST /api/setup",
	"GET /api/status",
	"GET /api/uptime/status",
	"GET /api/notice",
	"GET /api/user-agreement",
	"GET /api/privacy-policy",
	"GET /api/about",
	"GET /api/docs",
	"GET /api/home_page_content",
	"GET /api/ratio_config",
	"GET /api/user/groups",
	"GET /api/team/plans",
	"GET /api/service-catalog",

	// Anonymous account entry points.
	"GET /api/verification",
	"GET /api/reset_password",
	"POST /api/user/reset",
	"POST /api/user/register",
	"GET /api/user/login/encryption-key",
	"POST /api/user/login",
	"POST /api/user/login/2fa",
	"POST /api/user/login/verify",
	"POST /api/user/login/passkey/begin",
	"POST /api/user/login/passkey/finish",
	"POST /api/user/passkey/login/begin",
	"POST /api/user/passkey/login/finish",
	"GET /api/oauth/wechat",
	"GET /api/oauth/telegram/login",
	"GET /api/oauth/telegram/bind/:flow_token",

	// Browser session cookie endpoints.
	"POST /api/user/auth/refresh",
	"POST /api/user/auth/logout",

	// Payment callbacks.
	"POST /api/stripe/webhook",
	"POST /api/creem/webhook",
	"POST /api/waffo/webhook",
	"POST /api/waffo-pancake/webhook/:env",
	"GET /api/user/epay/notify",
	"POST /api/user/epay/notify",
	"GET /api/subscription/epay/notify",
	"POST /api/subscription/epay/notify",
	"GET /api/subscription/epay/return",
	"POST /api/subscription/epay/return",

	// API key authentication (TokenAuthReadOnly).
	"GET /api/usage/token/",
	"GET /api/log/token",
}

// accessTokenHelperRoutes are declared through handlePermissionRoute outside
// channelPermissionRoutes.
var accessTokenHelperRoutes = map[string]authz.Permission{
	"GET /api/task_plugin_options": authz.TaskPluginBind,
	"GET /api/audit":               authz.AuditRead,
}

func newAccessTokenScopeTestEngine(t *testing.T) *gin.Engine {
	t.Helper()
	gin.SetMode(gin.TestMode)
	engine := gin.New()
	// A permission route that is also in the static table panics here.
	require.NotPanics(t, func() {
		SetApiRouter(engine)
		SetDashboardRouter(engine)
		SetRelayRouter(engine)
		SetTaskPluginProtocolRouter(engine)
		SetVideoRouter(engine)
		SetTaskRouter(engine)
	})
	return engine
}

func TestAccessTokenRouteRulesCoverEveryDashboardRoute(t *testing.T) {
	engine := newAccessTokenScopeTestEngine(t)
	exempt := map[string]bool{}
	for _, key := range accessTokenExemptRoutes {
		exempt[key] = true
	}
	registered := map[string]bool{}
	panel := map[string]bool{}
	for _, route := range engine.Routes() {
		if !strings.HasPrefix(route.Path, "/api/") && !strings.HasPrefix(route.Path, "/pg/") {
			continue
		}
		key := route.Method + " " + route.Path
		registered[key] = true
		if !exempt[key] {
			panel[key] = true
		}
	}
	for _, key := range accessTokenExemptRoutes {
		assert.True(t, registered[key], "exempt route %s is no longer registered", key)
	}

	declared := map[string]int{}
	for _, key := range middleware.AccessTokenRouteRuleKeys() {
		declared[key]++
	}
	for key := range panel {
		assert.Equal(t, 1, declared[key], "panel route %s must be declared exactly once", key)
	}
	for key := range declared {
		assert.True(t, panel[key], "declared route %s is not a registered panel route", key)
	}

	permissionRoutes := map[string]authz.Permission{}
	for _, route := range channelPermissionRoutes {
		permissionRoutes[route.method+" "+joinPaths("/api/channel", route.path)] = route.permission
	}
	for key, permission := range map[string]authz.Permission{
		"GET /api/admin/tickets/":                       authz.SupportTicketRead,
		"GET /api/admin/tickets/assignees":              authz.SupportTicketRead,
		"GET /api/admin/tickets/reply-templates":        authz.SupportTicketRead,
		"POST /api/admin/tickets/reply-templates":       authz.SupportTicketWrite,
		"PUT /api/admin/tickets/reply-templates/:id":    authz.SupportTicketWrite,
		"DELETE /api/admin/tickets/reply-templates/:id": authz.SupportTicketWrite,
		"GET /api/admin/tickets/:id":                    authz.SupportTicketRead,
		"POST /api/admin/tickets/:id/replies":           authz.SupportTicketOperate,
		"POST /api/admin/tickets/:id/internal-notes":    authz.SupportTicketOperate,
		"PATCH /api/admin/tickets/:id":                  authz.SupportTicketOperate,
		"POST /api/admin/tickets/:id/read":              authz.SupportTicketRead,
	} {
		permissionRoutes[key] = permission
	}
	for key, permission := range accessTokenHelperRoutes {
		permissionRoutes[key] = permission
	}
	for key, permission := range permissionRoutes {
		rule, ok := middleware.AccessTokenRouteRule(key)
		require.True(t, ok, key)
		assert.Equal(t, "scope", rule.Kind(), key)
		assert.Equal(t, service.AccessTokenScopeOf(permission), rule.Scope(), key)
	}
}

func TestDashboardPerfMetricsRequiresAdminReadAccess(t *testing.T) {
	setupRelayRouterTestDB(t)
	require.NoError(t, model.DB.AutoMigrate(&model.UserAccessToken{}, &model.AuditLog{}, &model.PerfMetric{}))
	engine := gin.New()
	SetApiRouter(engine)
	for _, tc := range []struct {
		name, scope string
		role, want  int
	}{
		{"guest", "", 0, http.StatusUnauthorized},
		{"member", "log:read", common.RoleCommonUser, http.StatusForbidden},
		{"admin-profile", "profile:read", common.RoleAdminUser, http.StatusForbidden},
		{"admin-log", "log:read", common.RoleAdminUser, http.StatusOK},
	} {
		t.Run(tc.name, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodGet, "/api/data/perf-metrics/summary", nil)
			if tc.role != 0 {
				user := model.User{Username: tc.name, AffCode: tc.name, Role: tc.role, Group: "default", Status: common.UserStatusEnabled}
				require.NoError(t, model.DB.Create(&user).Error)
				suffix, err := common.GenerateRandomCharsKey(43)
				require.NoError(t, err)
				raw := model.AccessTokenPrefix + suffix
				token := model.UserAccessToken{Name: tc.name, TokenHash: model.AccessTokenFingerprint(raw), TokenHint: model.AccessTokenHint(raw)}
				require.NoError(t, token.SetScopes([]string{tc.scope}))
				require.NoError(t, model.CreateUserAccessToken(user.Id, &token, service.AccessTokenMaxPerUser))
				req.Header.Set("Authorization", "Bearer "+raw)
			}
			recorder := httptest.NewRecorder()
			engine.ServeHTTP(recorder, req)
			assert.Equal(t, tc.want, recorder.Code)
			assert.Contains(t, recorder.Header().Get("Cache-Control"), "no-store")
		})
	}
}

func TestTeamKeyPlaintextRoutesDisableCaching(t *testing.T) {
	setupRelayRouterTestDB(t)
	require.NoError(t, model.DB.AutoMigrate(&model.UserSession{}, &model.Team{}, &model.TeamMember{}, &model.TeamSeat{}, &model.TeamSubscription{}, &model.TeamAuditLog{}))
	user := model.User{Username: "team-key-cache", AffCode: "team-key-cache", Role: common.RoleCommonUser, Group: "default", Status: common.UserStatusEnabled, AuthVersion: 1}
	require.NoError(t, model.DB.Create(&user).Error)
	session, err := service.CreateLoginSession(user.Id, "password", "127.0.0.1", "team-key-test")
	require.NoError(t, err)
	model.InvalidateTeamRuntimeCache(user.Id)
	t.Cleanup(func() { model.InvalidateTeamRuntimeCache(user.Id) })
	team := model.Team{Name: "Studio", OwnerId: user.Id, Status: model.TeamStatusActive}
	require.NoError(t, model.DB.Create(&team).Error)
	member := model.TeamMember{TeamId: team.Id, UserId: user.Id, Role: model.TeamRoleOwner, Status: model.TeamMemberStatusActive}
	require.NoError(t, model.DB.Create(&member).Error)
	subscription := model.TeamSubscription{
		TeamId: team.Id, Status: model.TeamSubscriptionStatusActive,
		EndTime:          common.GetTimestamp() + 3600,
		BenefitsSnapshot: `{"group_ratios":{"default":1}}`,
	}
	require.NoError(t, model.DB.Create(&subscription).Error)
	engine := gin.New()
	SetApiRouter(engine)

	create := httptest.NewRequest(http.MethodPost, "/api/team/tokens", strings.NewReader(`{"name":"Studio key","owner_user_id":`+strconv.Itoa(user.Id)+`,"group":"default"}`))
	create.Header.Set("Content-Type", "application/json")
	create.Header.Set("Authorization", "Bearer "+session.AccessToken)
	created := httptest.NewRecorder()
	engine.ServeHTTP(created, create)
	delivery := requireTicketAPISuccess[struct {
		Token model.Token `json:"token"`
		Key   string      `json:"key"`
	}](t, created).Data
	require.NotEmpty(t, delivery.Key)
	assert.NotEqual(t, delivery.Key, delivery.Token.Key)
	assert.Contains(t, created.Header().Get("Cache-Control"), "no-store")

	reveal := httptest.NewRequest(http.MethodGet, "/api/team/tokens/"+strconv.Itoa(delivery.Token.Id)+"/key", nil)
	reveal.Header.Set("Authorization", "Bearer "+session.AccessToken)
	revealed := httptest.NewRecorder()
	engine.ServeHTTP(revealed, reveal)
	result := requireTicketAPISuccess[map[string]string](t, revealed).Data
	assert.Equal(t, delivery.Key, result["key"])
	assert.Contains(t, revealed.Header().Get("Cache-Control"), "no-store")
}

func setNotificationOptionsForTest(t *testing.T, enabled bool, notifications string) {
	t.Helper()

	common.OptionMapRWMutex.Lock()
	if common.OptionMap == nil {
		common.OptionMap = make(map[string]string)
	}
	previousEnabled, hadEnabled := common.OptionMap[console_setting.NotificationsEnabledOption]
	previousNotifications, hadNotifications := common.OptionMap[console_setting.NotificationsOption]
	common.OptionMap[console_setting.NotificationsEnabledOption] = strconv.FormatBool(enabled)
	common.OptionMap[console_setting.NotificationsOption] = notifications
	common.OptionMapRWMutex.Unlock()

	t.Cleanup(func() {
		common.OptionMapRWMutex.Lock()
		if hadEnabled {
			common.OptionMap[console_setting.NotificationsEnabledOption] = previousEnabled
		} else {
			delete(common.OptionMap, console_setting.NotificationsEnabledOption)
		}
		if hadNotifications {
			common.OptionMap[console_setting.NotificationsOption] = previousNotifications
		} else {
			delete(common.OptionMap, console_setting.NotificationsOption)
		}
		common.OptionMapRWMutex.Unlock()
	})
}

func createNotificationTestUser(t *testing.T, username, group string, role int, scopes []string) (model.User, string) {
	t.Helper()

	user := model.User{
		Username: username,
		AffCode:  username,
		Role:     role,
		Group:    group,
		Status:   common.UserStatusEnabled,
	}
	require.NoError(t, model.DB.Create(&user).Error)

	suffix, err := common.GenerateRandomCharsKey(43)
	require.NoError(t, err)
	rawToken := model.AccessTokenPrefix + suffix
	token := model.UserAccessToken{
		Name:      "notification test",
		TokenHash: model.AccessTokenFingerprint(rawToken),
		TokenHint: model.AccessTokenHint(rawToken),
	}
	require.NoError(t, token.SetScopes(scopes))
	require.NoError(t, model.CreateUserAccessToken(user.Id, &token, service.AccessTokenMaxPerUser))
	return user, rawToken
}

func requestNotificationTestAPI(engine *gin.Engine, token string) *httptest.ResponseRecorder {
	request := httptest.NewRequest(http.MethodGet, "/api/notifications", nil)
	if token != "" {
		request.Header.Set("Authorization", "Bearer "+token)
	}
	response := httptest.NewRecorder()
	engine.ServeHTTP(response, request)
	return response
}

func TestNotificationsRequireAuthenticationAndFilterRecipients(t *testing.T) {
	setupRelayRouterTestDB(t)
	require.NoError(t, model.DB.AutoMigrate(&model.UserAccessToken{}, &model.AuditLog{}))

	allUsers := model.User{Username: "notification-all", AffCode: "notification-all", Role: common.RoleCommonUser, Group: "svip", Status: common.UserStatusEnabled}
	require.NoError(t, model.DB.Create(&allUsers).Error)
	groupMember, groupToken := createNotificationTestUser(t, "notification-group", "vip", common.RoleCommonUser, []string{"profile:read"})
	selectedAccount, selectedToken := createNotificationTestUser(t, "notification-selected", "default", common.RoleCommonUser, []string{"profile:read"})
	_, unrelatedToken := createNotificationTestUser(t, "notification-unrelated", "svip", common.RoleCommonUser, []string{"profile:read"})
	_, insufficientScopeToken := createNotificationTestUser(t, "notification-no-scope", "default", common.RoleCommonUser, []string{"wallet:read"})

	notifications := []console_setting.Notification{
		{ID: "all", Type: "info", Title: map[string]string{"en": "All"}, Content: map[string]string{"en": "Everyone"}, Audience: console_setting.NotificationAudience{AllUsers: true}, PublishDate: "2026-12-04T00:00:00Z"},
		{ID: "group", Type: "success", Title: map[string]string{"en": "Group"}, Content: map[string]string{"en": "Group members"}, Audience: console_setting.NotificationAudience{Groups: []string{"vip"}}, PublishDate: "2026-12-02T00:00:00Z"},
		{ID: "account", Type: "warning", Title: map[string]string{"en": "Account"}, Content: map[string]string{"en": "Selected account"}, Audience: console_setting.NotificationAudience{UserIDs: []int{selectedAccount.Id}}, PublishDate: "2026-12-03T00:00:00Z"},
		{ID: "union", Type: "error", Title: map[string]string{"en": "Union"}, Content: map[string]string{"en": "Group or account"}, Audience: console_setting.NotificationAudience{Groups: []string{"vip"}, UserIDs: []int{selectedAccount.Id}}, PublishDate: "2026-12-01T00:00:00Z"},
	}
	notificationData, err := common.Marshal(notifications)
	require.NoError(t, err)
	setNotificationOptionsForTest(t, true, string(notificationData))

	engine := gin.New()
	SetApiRouter(engine)
	assert.Equal(t, http.StatusUnauthorized, requestNotificationTestAPI(engine, "").Code)
	assert.Equal(t, http.StatusForbidden, requestNotificationTestAPI(engine, insufficientScopeToken).Code)

	for _, test := range []struct {
		name  string
		token string
		want  []string
	}{
		{name: "group recipient", token: groupToken, want: []string{"union", "group", "all"}},
		{name: "specific account recipient", token: selectedToken, want: []string{"union", "account", "all"}},
		{name: "unrelated account", token: unrelatedToken, want: []string{"all"}},
	} {
		t.Run(test.name, func(t *testing.T) {
			response := requestNotificationTestAPI(engine, test.token)
			assert.Equal(t, http.StatusOK, response.Code, response.Body.String())
			assert.Contains(t, response.Header().Get("Cache-Control"), "no-store")
			var payload struct {
				Success bool `json:"success"`
				Data    []struct {
					ID string `json:"id"`
				} `json:"data"`
			}
			require.NoError(t, common.Unmarshal(response.Body.Bytes(), &payload))
			require.True(t, payload.Success)
			ids := make([]string, 0, len(payload.Data))
			for _, notification := range payload.Data {
				ids = append(ids, notification.ID)
			}
			assert.Equal(t, test.want, ids)
			assert.NotContains(t, response.Body.String(), "audience")
			assert.NotContains(t, response.Body.String(), "user_ids")
		})
	}

	require.NoError(t, model.DB.AutoMigrate(&model.UserSession{}, &model.IdentityBinding{}, &model.IdentityVerificationRequest{}))
	previousSecret := common.SessionSecret
	common.SessionSecret = "notification-session-test"
	t.Cleanup(func() { common.SessionSecret = previousSecret })
	request, err := model.RequirePersonalIdentity(1, common.RoleRootUser, groupMember.Id, "notification-test")
	require.NoError(t, err)
	session, err := service.CreateLoginSession(groupMember.Id, "password", "", "")
	require.NoError(t, err)
	restricted := requestNotificationTestAPI(engine, session.AccessToken)
	require.Equal(t, http.StatusOK, restricted.Code, restricted.Body.String())
	var restrictedPayload struct {
		Data []struct {
			ID   string `json:"id"`
			Kind string `json:"kind"`
		} `json:"data"`
	}
	require.NoError(t, common.Unmarshal(restricted.Body.Bytes(), &restrictedPayload))
	require.Len(t, restrictedPayload.Data, 1)
	assert.Equal(t, "identity-requirement:"+strconv.FormatInt(request.ID, 10), restrictedPayload.Data[0].ID)
	assert.Equal(t, "identity_requirement", restrictedPayload.Data[0].Kind)
	assert.Equal(t, http.StatusForbidden, requestNotificationTestAPI(engine, groupToken).Code)

	setNotificationOptionsForTest(t, false, string(notificationData))
	response := requestNotificationTestAPI(engine, selectedToken)
	var disabledPayload struct {
		Data []any `json:"data"`
	}
	require.NoError(t, common.Unmarshal(response.Body.Bytes(), &disabledPayload))
	assert.Empty(t, disabledPayload.Data)
	assert.Greater(t, groupMember.Id, 0)
}

func TestNotificationOptionRejectsUnknownRecipients(t *testing.T) {
	setupRelayRouterTestDB(t)
	require.NoError(t, model.DB.AutoMigrate(&model.UserAccessToken{}, &model.AuditLog{}, &model.Option{}))
	setNotificationOptionsForTest(t, false, "[]")
	root, tokenValue := createNotificationTestUser(t, "notification-root", "default", common.RoleRootUser, []string{"option:write"})
	recipient, _ := createNotificationTestUser(t, "notification-recipient", "vip", common.RoleCommonUser, []string{"profile:read"})

	engine := gin.New()
	SetApiRouter(engine)
	requestOption := func(t *testing.T, audience console_setting.NotificationAudience) *httptest.ResponseRecorder {
		t.Helper()
		notification := console_setting.Notification{
			ID:          "targeted",
			Type:        "info",
			Title:       map[string]string{"en": "Update"},
			Content:     map[string]string{"en": "Details"},
			Audience:    audience,
			PublishDate: "2026-12-01T12:00:00Z",
		}
		notifications, err := common.Marshal([]console_setting.Notification{notification})
		require.NoError(t, err)
		body, err := common.Marshal(map[string]any{
			"key":   console_setting.NotificationsOption,
			"value": string(notifications),
		})
		require.NoError(t, err)
		request := httptest.NewRequest(http.MethodPut, "/api/option/", strings.NewReader(string(body)))
		request.Header.Set("Authorization", "Bearer "+tokenValue)
		request.Header.Set("Content-Type", "application/json")
		response := httptest.NewRecorder()
		engine.ServeHTTP(response, request)
		return response
	}

	for _, test := range []struct {
		name     string
		audience console_setting.NotificationAudience
	}{
		{name: "unknown group", audience: console_setting.NotificationAudience{Groups: []string{"not-configured"}}},
		{name: "missing account", audience: console_setting.NotificationAudience{UserIDs: []int{root.Id + 100000}}},
	} {
		t.Run(test.name, func(t *testing.T) {
			response := requestOption(t, test.audience)
			var payload struct {
				Success bool `json:"success"`
			}
			require.NoError(t, common.Unmarshal(response.Body.Bytes(), &payload))
			assert.False(t, payload.Success)
		})
	}

	response := requestOption(t, console_setting.NotificationAudience{UserIDs: []int{recipient.Id}})
	var savedPayload struct {
		Success bool `json:"success"`
	}
	require.NoError(t, common.Unmarshal(response.Body.Bytes(), &savedPayload))
	assert.True(t, savedPayload.Success)

	var savedOption model.Option
	require.NoError(t, model.DB.Where("key = ?", console_setting.NotificationsOption).First(&savedOption).Error)
	var savedNotifications []console_setting.Notification
	require.NoError(t, common.UnmarshalJsonStr(savedOption.Value, &savedNotifications))
	require.Len(t, savedNotifications, 1)
	assert.Equal(t, "targeted", savedNotifications[0].ID)
}

func TestRegistrationManagementRejectsPersonalAccessTokens(t *testing.T) {
	setupRelayRouterTestDB(t)
	require.NoError(t, model.DB.AutoMigrate(&model.UserAccessToken{}, &model.AuditLog{}))
	engine := gin.New()
	SetApiRouter(engine)
	root := model.User{Username: "root-abuse", AffCode: "root-abuse", Role: common.RoleRootUser, Status: common.UserStatusEnabled, Group: "default"}
	require.NoError(t, model.DB.Create(&root).Error)
	suffix, err := common.GenerateRandomCharsKey(43)
	require.NoError(t, err)
	raw := model.AccessTokenPrefix + suffix
	token := model.UserAccessToken{Name: "root-abuse", TokenHash: model.AccessTokenFingerprint(raw), TokenHint: model.AccessTokenHint(raw)}
	require.NoError(t, token.SetScopes([]string{"billing:read", "billing:write", "user:read", "user:write", "option:read", "option:write"}))
	require.NoError(t, model.CreateUserAccessToken(root.Id, &token, service.AccessTokenMaxPerUser))
	for _, tc := range []struct{ method, path string }{
		{http.MethodGet, "/api/user/invite_rewards"}, {http.MethodGet, "/api/user/registration_events"},
		{http.MethodGet, "/api/user/registration_blocks"}, {http.MethodPut, "/api/user/registration_blocks"},
		{http.MethodPost, "/api/user/invite_rewards/batch"}, {http.MethodPost, "/api/user/invite_rewards/1/revoke"},
		{http.MethodGet, "/api/option/custom_rules"}, {http.MethodPut, "/api/option/custom_rules"}, {http.MethodPost, "/api/option/custom_rules/preview"},
	} {
		t.Run(tc.method+tc.path, func(t *testing.T) {
			req := httptest.NewRequest(tc.method, tc.path, strings.NewReader(`{}`))
			req.Header.Set("Authorization", "Bearer "+raw)
			response := httptest.NewRecorder()
			engine.ServeHTTP(response, req)
			assert.Equal(t, http.StatusForbidden, response.Code, response.Body.String())
			assert.NotContains(t, response.Body.String(), raw)
		})
	}
}

func TestAccessTokenCatalogCoversEveryPermission(t *testing.T) {
	catalog := service.AccessTokenCatalog(1, common.RoleRootUser)
	scopes := map[string]bool{}
	resources := map[string]int{}
	for _, group := range catalog {
		for _, resource := range group.Resources {
			resources[resource.Resource]++
			for _, action := range resource.Actions {
				scopes[resource.Resource+":"+action.Action] = true
			}
		}
	}
	for _, permission := range authz.AllPermissions() {
		assert.True(t, scopes[service.AccessTokenScopeOf(permission)], "root catalog lacks %s", service.AccessTokenScopeOf(permission))
	}
	for resource, count := range resources {
		assert.Equal(t, 1, count, "resource %s appears in more than one catalog entry", resource)
	}
}

func TestAccessTokenVerificationScopesAreAllListed(t *testing.T) {
	files, err := filepath.Glob("../service/*.go")
	require.NoError(t, err)
	fileSet := token.NewFileSet()
	var scopes []string
	for _, file := range files {
		if strings.HasSuffix(file, "_test.go") {
			continue
		}
		parsed, err := parser.ParseFile(fileSet, file, nil, 0)
		require.NoError(t, err)
		for _, declaration := range parsed.Decls {
			general, ok := declaration.(*ast.GenDecl)
			if !ok || general.Tok != token.CONST {
				continue
			}
			for _, spec := range general.Specs {
				value := spec.(*ast.ValueSpec)
				for i, name := range value.Names {
					if !strings.HasPrefix(name.Name, "VerificationScope") || i >= len(value.Values) {
						continue
					}
					literal, ok := value.Values[i].(*ast.BasicLit)
					require.True(t, ok, name.Name)
					scope, err := strconv.Unquote(literal.Value)
					require.NoError(t, err)
					scopes = append(scopes, scope)
				}
			}
		}
	}
	require.NotEmpty(t, scopes)
	for _, scope := range scopes {
		_, listed := service.AccessTokenVerificationScope(scope)
		assert.True(t, listed, "verification scope %s has no access token rule", scope)
	}
}
