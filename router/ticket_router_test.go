package router

import (
	"bytes"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/service/authz"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// These tests exercise the support-ticket HTTP contract through the production
// router: dashboard authentication, Casbin permissions, ownership scoping,
// internal-note visibility and read state are all asserted on real responses.

type ticketRouterTestFixture struct {
	engine        *gin.Engine
	tokens        map[int]string
	customer      model.User
	otherCustomer model.User
	admin         model.User
	otherAdmin    model.User
	readOnlyAdmin model.User
	disabledAdmin model.User
}

type ticketTestAPIResponse[T any] struct {
	Success bool   `json:"success"`
	Message string `json:"message"`
	Data    T      `json:"data"`
}

type ticketTestListPage struct {
	Page     int                           `json:"page"`
	PageSize int                           `json:"page_size"`
	Total    int                           `json:"total"`
	Items    []model.SupportTicketListItem `json:"items"`
}

func setupTicketRouterTest(t *testing.T) *ticketRouterTestFixture {
	t.Helper()

	setupRelayRouterTestDB(t)
	require.NoError(t, model.MigrateSupportTickets(model.DB))
	require.NoError(t, model.DB.AutoMigrate(
		&model.UserSession{},
		&model.AuditLog{},
		&model.CasbinRule{},
		&model.AuthzRole{},
	))

	// authz.Init only seeds the built-in role baselines on the master path; the
	// relay router fixture initializes the database as a follower.
	wasMaster := common.IsMasterNode
	common.IsMasterNode = true
	initErr := authz.Init(model.DB)
	common.IsMasterNode = wasMaster
	require.NoError(t, initErr)

	gin.SetMode(gin.TestMode)
	fixture := &ticketRouterTestFixture{tokens: map[int]string{}}
	fixture.engine = gin.New()
	SetApiRouter(fixture.engine)

	fixture.customer = fixture.createUser(t, "ticket-router-customer", common.RoleCommonUser)
	fixture.otherCustomer = fixture.createUser(t, "ticket-router-other", common.RoleCommonUser)
	fixture.admin = fixture.createUser(t, "ticket-router-admin", common.RoleAdminUser)
	fixture.otherAdmin = fixture.createUser(t, "ticket-router-admin-two", common.RoleAdminUser)
	fixture.readOnlyAdmin = fixture.createUser(t, "ticket-router-readonly", common.RoleAdminUser)
	fixture.disabledAdmin = fixture.createUserWithoutSession(t, "ticket-router-disabled", common.RoleAdminUser, common.UserStatusDisabled)

	// A read-only administrator keeps the baseline read grant and loses operate
	// and template-write.
	require.NoError(t, authz.SetUserPermissions(fixture.readOnlyAdmin.Id, authz.PermissionsMap{
		authz.ResourceSupportTicket: {
			authz.ActionTicketRead:    true,
			authz.ActionTicketOperate: false,
			authz.ActionTicketWrite:   false,
		},
	}))
	return fixture
}

func (f *ticketRouterTestFixture) createUser(t *testing.T, username string, role int) model.User {
	t.Helper()
	user := f.createUserWithoutSession(t, username, role, common.UserStatusEnabled)
	bundle, err := service.CreateLoginSession(user.Id, "password", "127.0.0.1", "ticket-router-test")
	require.NoError(t, err)
	f.tokens[user.Id] = bundle.AccessToken
	return user
}

func (f *ticketRouterTestFixture) createUserWithoutSession(t *testing.T, username string, role, status int) model.User {
	t.Helper()
	user := model.User{
		Username:    username,
		AffCode:     username,
		Role:        role,
		Status:      status,
		Group:       "default",
		AuthVersion: 1,
	}
	require.NoError(t, model.DB.Create(&user).Error)
	return user
}

// request issues an HTTP request as as; a nil as sends no credentials and an
// empty body sends no body at all.
func (f *ticketRouterTestFixture) request(t *testing.T, method, path string, as *model.User, body []byte) *httptest.ResponseRecorder {
	t.Helper()
	request := httptest.NewRequest(method, path, bytes.NewReader(body))
	if as != nil {
		token, ok := f.tokens[as.Id]
		require.True(t, ok, "user %d has no login session", as.Id)
		request.Header.Set("Authorization", "Bearer "+token)
	}
	if body != nil {
		request.Header.Set("Content-Type", "application/json")
	}
	recorder := httptest.NewRecorder()
	f.engine.ServeHTTP(recorder, request)
	return recorder
}

func (f *ticketRouterTestFixture) createTicket(t *testing.T, as *model.User, subject, category, priority, body string) model.SupportTicket {
	t.Helper()
	recorder := f.request(t, http.MethodPost, "/api/tickets", as, ticketTestJSON(t, map[string]any{
		"subject":  subject,
		"category": category,
		"priority": priority,
		"body":     body,
	}))
	return requireTicketAPISuccess[model.SupportTicket](t, recorder).Data
}

func ticketTestJSON(t *testing.T, payload any) []byte {
	t.Helper()
	encoded, err := common.Marshal(payload)
	require.NoError(t, err)
	return encoded
}

func decodeTicketTestResponse[T any](t *testing.T, recorder *httptest.ResponseRecorder) ticketTestAPIResponse[T] {
	t.Helper()
	var response ticketTestAPIResponse[T]
	require.NoError(t, common.Unmarshal(recorder.Body.Bytes(), &response), recorder.Body.String())
	return response
}

func requireTicketAPISuccess[T any](t *testing.T, recorder *httptest.ResponseRecorder) ticketTestAPIResponse[T] {
	t.Helper()
	require.Equal(t, http.StatusOK, recorder.Code, recorder.Body.String())
	response := decodeTicketTestResponse[T](t, recorder)
	require.True(t, response.Success, recorder.Body.String())
	return response
}

func requireTicketAPIError(t *testing.T, recorder *httptest.ResponseRecorder, status int, message string) {
	t.Helper()
	require.Equal(t, status, recorder.Code, recorder.Body.String())
	response := decodeTicketTestResponse[any](t, recorder)
	require.False(t, response.Success, recorder.Body.String())
	require.Equal(t, message, response.Message, recorder.Body.String())
}

func ticketTestIDs(items []model.SupportTicketListItem) []int64 {
	ids := make([]int64, 0, len(items))
	for i := range items {
		ids = append(ids, items[i].ID)
	}
	return ids
}

func TestSupportTicketUserAPIScopesTicketsToOwner(t *testing.T) {
	fixture := setupTicketRouterTest(t)

	unauthorized := "Unauthorized, invalid access token"
	requireTicketAPIError(t, fixture.request(t, http.MethodGet, "/api/tickets", nil, nil), http.StatusUnauthorized, unauthorized)
	requireTicketAPIError(t, fixture.request(t, http.MethodPost, "/api/tickets", nil, ticketTestJSON(t, map[string]any{})), http.StatusUnauthorized, unauthorized)

	ticket := fixture.createTicket(t, &fixture.customer, "Cannot sign in", "account", "high", "I cannot sign in.")
	assert.Positive(t, ticket.ID)
	assert.Equal(t, fixture.customer.Id, ticket.UserID)
	assert.Equal(t, model.SupportTicketStatusOpen, ticket.Status)
	assert.Equal(t, model.SupportTicketPriorityHigh, ticket.Priority)
	assert.Equal(t, "Cannot sign in", ticket.Subject)

	otherTicket := fixture.createTicket(t, &fixture.otherCustomer, "Billing question", "billing", "normal", "My invoice is wrong.")

	listRecorder := fixture.request(t, http.MethodGet, "/api/tickets", &fixture.customer, nil)
	page := requireTicketAPISuccess[ticketTestListPage](t, listRecorder).Data
	assert.Contains(t, listRecorder.Header().Get("Cache-Control"), "no-store")
	assert.Equal(t, 1, page.Total)
	require.Len(t, page.Items, 1)
	assert.Equal(t, ticket.ID, page.Items[0].ID)
	assert.Equal(t, "I cannot sign in.", page.Items[0].LastMessage)
	assert.False(t, page.Items[0].Unread)

	otherPage := requireTicketAPISuccess[ticketTestListPage](t, fixture.request(t, http.MethodGet, "/api/tickets", &fixture.otherCustomer, nil)).Data
	assert.Equal(t, 1, otherPage.Total)
	require.Len(t, otherPage.Items, 1)
	assert.Equal(t, otherTicket.ID, otherPage.Items[0].ID)

	detail := requireTicketAPISuccess[model.SupportTicketDetail](
		t, fixture.request(t, http.MethodGet, fmt.Sprintf("/api/tickets/%d", ticket.ID), &fixture.customer, nil),
	).Data
	require.Len(t, detail.Messages, 1)
	assert.Equal(t, "I cannot sign in.", detail.Messages[0].Body)
	assert.Equal(t, model.SupportTicketVisibilityPublic, detail.Messages[0].Visibility)

	// Every ownership check reduces a foreign ticket to "not found" without
	// leaking its subject, conversation or status.
	foreignRequests := []struct {
		name    string
		method  string
		path    string
		payload []byte
	}{
		{name: "detail", method: http.MethodGet, path: fmt.Sprintf("/api/tickets/%d", ticket.ID)},
		{name: "reply", method: http.MethodPost, path: fmt.Sprintf("/api/tickets/%d/replies", ticket.ID), payload: ticketTestJSON(t, map[string]any{"body": "Hijacked reply"})},
		{name: "status", method: http.MethodPatch, path: fmt.Sprintf("/api/tickets/%d/status", ticket.ID), payload: ticketTestJSON(t, map[string]any{"status": model.SupportTicketStatusClosed})},
		{name: "read", method: http.MethodPost, path: fmt.Sprintf("/api/tickets/%d/read", ticket.ID)},
	}
	for _, testCase := range foreignRequests {
		t.Run("foreign customer cannot "+testCase.name, func(t *testing.T) {
			recorder := fixture.request(t, testCase.method, testCase.path, &fixture.otherCustomer, testCase.payload)
			requireTicketAPIError(t, recorder, http.StatusOK, "Ticket not found")
			assert.NotContains(t, recorder.Body.String(), "Cannot sign in")
			assert.NotContains(t, recorder.Body.String(), `"messages"`)
		})
	}

	userDetail := requireTicketAPISuccess[model.SupportTicketDetail](
		t, fixture.request(t, http.MethodGet, fmt.Sprintf("/api/tickets/%d", ticket.ID), &fixture.customer, nil),
	).Data
	require.Len(t, userDetail.Messages, 1, "a foreign reply or status change must not mutate the ticket")
	assert.Equal(t, model.SupportTicketStatusOpen, userDetail.SupportTicket.Status)

	// Admin routes require the administrator role before Casbin is consulted.
	requireTicketAPIError(t, fixture.request(t, http.MethodGet, "/api/admin/tickets/", nil, nil), http.StatusUnauthorized, unauthorized)
	requireTicketAPIError(t, fixture.request(t, http.MethodGet, "/api/admin/tickets/", &fixture.customer, nil), http.StatusForbidden, "Unauthorized, insufficient privileges")
	requireTicketAPIError(
		t,
		fixture.request(t, http.MethodPost, fmt.Sprintf("/api/admin/tickets/%d/replies", ticket.ID), &fixture.customer, ticketTestJSON(t, map[string]any{"body": "Hijacked reply"})),
		http.StatusForbidden,
		"Unauthorized, insufficient privileges",
	)

	adminRecorder := fixture.request(t, http.MethodGet, "/api/admin/tickets/", &fixture.admin, nil)
	adminPage := requireTicketAPISuccess[ticketTestListPage](t, adminRecorder).Data
	assert.Contains(t, adminRecorder.Header().Get("Cache-Control"), "no-store")
	assert.Equal(t, 2, adminPage.Total)
	assert.ElementsMatch(t, []int64{ticket.ID, otherTicket.ID}, ticketTestIDs(adminPage.Items))
	adminUsernames := map[int64]string{}
	for i := range adminPage.Items {
		adminUsernames[adminPage.Items[i].ID] = adminPage.Items[i].Username
	}
	assert.Equal(t, fixture.customer.Username, adminUsernames[ticket.ID])
	assert.Equal(t, fixture.otherCustomer.Username, adminUsernames[otherTicket.ID])
}

func TestSupportTicketAdminAPIPermissionsInternalNotesAndReadIsolation(t *testing.T) {
	fixture := setupTicketRouterTest(t)
	customer := fixture.customer
	ticket := fixture.createTicket(t, &customer, "API errors", "api_usage", "normal", "Every request fails.")
	ticketPath := fmt.Sprintf("/api/admin/tickets/%d", ticket.ID)

	adminList := requireTicketAPISuccess[ticketTestListPage](t, fixture.request(t, http.MethodGet, "/api/admin/tickets/", &fixture.admin, nil)).Data
	require.Equal(t, 1, adminList.Total)
	require.Len(t, adminList.Items, 1)
	assert.True(t, adminList.Items[0].Unread)
	assert.Equal(t, customer.Username, adminList.Items[0].Username)
	assert.Equal(t, "Every request fails.", adminList.Items[0].LastMessage)

	detailRecorder := fixture.request(t, http.MethodGet, ticketPath, &fixture.admin, nil)
	detail := requireTicketAPISuccess[model.SupportTicketDetail](t, detailRecorder).Data
	require.Len(t, detail.Messages, 1)
	assert.Equal(t, customer.Username, detail.Username)
	assert.Contains(t, detailRecorder.Header().Get("Cache-Control"), "no-store")

	readAdminList := requireTicketAPISuccess[ticketTestListPage](t, fixture.request(t, http.MethodGet, "/api/admin/tickets/", &fixture.admin, nil)).Data
	require.Len(t, readAdminList.Items, 1)
	assert.False(t, readAdminList.Items[0].Unread, "reading the ticket clears unread for this administrator")
	unreadOtherAdminList := requireTicketAPISuccess[ticketTestListPage](t, fixture.request(t, http.MethodGet, "/api/admin/tickets/", &fixture.otherAdmin, nil)).Data
	require.Len(t, unreadOtherAdminList.Items, 1)
	assert.True(t, unreadOtherAdminList.Items[0].Unread, "read state is isolated per administrator")

	requireTicketAPISuccess[map[string]any](t, fixture.request(
		t, http.MethodPost, ticketPath+"/internal-notes", &fixture.admin, ticketTestJSON(t, map[string]any{"body": "INTERNAL-ONLY-NOTE"}),
	))
	requireTicketAPISuccess[map[string]any](t, fixture.request(
		t, http.MethodPost, ticketPath+"/replies", &fixture.admin, ticketTestJSON(t, map[string]any{"body": "We are reviewing this."}),
	))

	adminDetail := requireTicketAPISuccess[model.SupportTicketDetail](t, fixture.request(t, http.MethodGet, ticketPath, &fixture.admin, nil)).Data
	require.Len(t, adminDetail.Messages, 3)
	assert.Equal(t, "INTERNAL-ONLY-NOTE", adminDetail.Messages[1].Body)
	assert.Equal(t, model.SupportTicketVisibilityNote, adminDetail.Messages[1].Visibility)
	assert.Equal(t, model.SupportTicketStatusWaiting, adminDetail.SupportTicket.Status)

	// The customer list reports the public reply as unread before the detail
	// request marks the conversation read.
	userListRecorder := fixture.request(t, http.MethodGet, "/api/tickets", &customer, nil)
	userList := requireTicketAPISuccess[ticketTestListPage](t, userListRecorder).Data
	require.Len(t, userList.Items, 1)
	assert.True(t, userList.Items[0].Unread)
	assert.Equal(t, "We are reviewing this.", userList.Items[0].LastMessage)
	assert.NotContains(t, userListRecorder.Body.String(), "INTERNAL-ONLY-NOTE")

	userDetailRecorder := fixture.request(t, http.MethodGet, fmt.Sprintf("/api/tickets/%d", ticket.ID), &customer, nil)
	userDetail := requireTicketAPISuccess[model.SupportTicketDetail](t, userDetailRecorder).Data
	require.Len(t, userDetail.Messages, 2, "an internal note never reaches the customer conversation")
	for i := range userDetail.Messages {
		assert.Equal(t, model.SupportTicketVisibilityPublic, userDetail.Messages[i].Visibility)
	}
	assert.NotContains(t, userDetailRecorder.Body.String(), "INTERNAL-ONLY-NOTE")
	assert.NotContains(t, userDetailRecorder.Body.String(), `"visibility":"internal"`)

	// Internal-note bodies are not searchable from the customer endpoint.
	userKeyword := requireTicketAPISuccess[ticketTestListPage](t, fixture.request(t, http.MethodGet, "/api/tickets?keyword=INTERNAL-ONLY-NOTE", &customer, nil)).Data
	assert.Zero(t, userKeyword.Total)
	adminKeyword := requireTicketAPISuccess[ticketTestListPage](t, fixture.request(t, http.MethodGet, "/api/admin/tickets/?keyword=INTERNAL-ONLY-NOTE", &fixture.admin, nil)).Data
	assert.Equal(t, 1, adminKeyword.Total)

	requireTicketAPISuccess[map[string]any](t, fixture.request(t, http.MethodPost, fmt.Sprintf("/api/tickets/%d/read", ticket.ID), &customer, nil))
	readUserList := requireTicketAPISuccess[ticketTestListPage](t, fixture.request(t, http.MethodGet, "/api/tickets", &customer, nil)).Data
	require.Len(t, readUserList.Items, 1)
	assert.False(t, readUserList.Items[0].Unread)

	// Per-administrator read isolation survives a second administrator's read.
	requireTicketAPISuccess[model.SupportTicketDetail](t, fixture.request(t, http.MethodGet, ticketPath, &fixture.otherAdmin, nil))
	otherAdminRead := requireTicketAPISuccess[ticketTestListPage](t, fixture.request(t, http.MethodGet, "/api/admin/tickets/", &fixture.otherAdmin, nil)).Data
	require.Len(t, otherAdminRead.Items, 1)
	assert.False(t, otherAdminRead.Items[0].Unread)
	adminStillRead := requireTicketAPISuccess[ticketTestListPage](t, fixture.request(t, http.MethodGet, "/api/admin/tickets/", &fixture.admin, nil)).Data
	require.Len(t, adminStillRead.Items, 1)
	assert.False(t, adminStillRead.Items[0].Unread, "the other administrator's read does not move this administrator's cursor")

	// A read-only administrator may read but not operate or manage templates.
	requireTicketAPISuccess[ticketTestListPage](t, fixture.request(t, http.MethodGet, "/api/admin/tickets/", &fixture.readOnlyAdmin, nil))
	requireTicketAPISuccess[model.SupportTicketDetail](t, fixture.request(t, http.MethodGet, ticketPath, &fixture.readOnlyAdmin, nil))
	requireTicketAPISuccess[[]map[string]any](t, fixture.request(t, http.MethodGet, "/api/admin/tickets/assignees", &fixture.readOnlyAdmin, nil))
	requireTicketAPISuccess[[]model.SupportTicketReplyTemplate](t, fixture.request(t, http.MethodGet, "/api/admin/tickets/reply-templates", &fixture.readOnlyAdmin, nil))
	for _, testCase := range []struct {
		name    string
		method  string
		path    string
		payload []byte
	}{
		{name: "reply", method: http.MethodPost, path: ticketPath + "/replies", payload: ticketTestJSON(t, map[string]any{"body": "Reply"})},
		{name: "internal note", method: http.MethodPost, path: ticketPath + "/internal-notes", payload: ticketTestJSON(t, map[string]any{"body": "Note"})},
		{name: "update", method: http.MethodPatch, path: ticketPath, payload: ticketTestJSON(t, map[string]any{"priority": model.SupportTicketPriorityLow})},
		{name: "create template", method: http.MethodPost, path: "/api/admin/tickets/reply-templates", payload: ticketTestJSON(t, map[string]any{"title": "Read only", "body": "Body"})},
		{name: "update template", method: http.MethodPut, path: "/api/admin/tickets/reply-templates/1", payload: ticketTestJSON(t, map[string]any{"title": "Read only", "body": "Body"})},
		{name: "delete template", method: http.MethodDelete, path: "/api/admin/tickets/reply-templates/1"},
	} {
		t.Run("read-only admin cannot "+testCase.name, func(t *testing.T) {
			requireTicketAPIError(
				t,
				fixture.request(t, testCase.method, testCase.path, &fixture.readOnlyAdmin, testCase.payload),
				http.StatusForbidden,
				"Unauthorized, insufficient privileges",
			)
		})
	}

	// Administrators can assign, reprioritize and resolve.
	unassignedBefore := requireTicketAPISuccess[ticketTestListPage](t, fixture.request(t, http.MethodGet, "/api/admin/tickets/?assignee_id=unassigned", &fixture.admin, nil)).Data
	assert.Equal(t, 1, unassignedBefore.Total)
	requireTicketAPISuccess[map[string]any](t, fixture.request(
		t, http.MethodPatch, ticketPath, &fixture.otherAdmin, ticketTestJSON(t, map[string]any{"assignee_id": fixture.admin.Id, "priority": model.SupportTicketPriorityUrgent, "status": model.SupportTicketStatusResolved}),
	))
	updatedDetail := requireTicketAPISuccess[model.SupportTicketDetail](t, fixture.request(t, http.MethodGet, ticketPath, &fixture.admin, nil)).Data
	require.NotNil(t, updatedDetail.SupportTicket.AssigneeID)
	assert.Equal(t, fixture.admin.Id, *updatedDetail.SupportTicket.AssigneeID)
	assert.Equal(t, fixture.admin.Username, updatedDetail.AssigneeName)
	assert.Equal(t, model.SupportTicketPriorityUrgent, updatedDetail.SupportTicket.Priority)
	assert.Equal(t, model.SupportTicketStatusResolved, updatedDetail.SupportTicket.Status)

	requireTicketAPIError(
		t,
		fixture.request(t, http.MethodPatch, ticketPath, &fixture.admin, ticketTestJSON(t, map[string]any{"assignee_id": customer.Id})),
		http.StatusOK,
		"The assignee must be an active administrator",
	)
	requireTicketAPIError(
		t,
		fixture.request(t, http.MethodPatch, ticketPath, &fixture.admin, ticketTestJSON(t, map[string]any{"assignee_id": fixture.disabledAdmin.Id})),
		http.StatusOK,
		"The assignee must be an active administrator",
	)

	// Listing filters and unassigned filtering use the same admin surface.
	for _, testCase := range []struct {
		name        string
		query       string
		wantTotal   int
		wantSubject string
	}{
		{name: "status", query: "status=resolved", wantTotal: 1, wantSubject: "API errors"},
		{name: "other status", query: "status=closed", wantTotal: 0},
		{name: "priority", query: "priority=urgent", wantTotal: 1, wantSubject: "API errors"},
		{name: "category", query: "category=api_usage", wantTotal: 1, wantSubject: "API errors"},
		{name: "keyword subject", query: "keyword=API+errors", wantTotal: 1, wantSubject: "API errors"},
		{name: "keyword customer", query: "keyword=" + customer.Username, wantTotal: 1, wantSubject: "API errors"},
		{name: "assignee", query: fmt.Sprintf("assignee_id=%d", fixture.admin.Id), wantTotal: 1, wantSubject: "API errors"},
		{name: "not assigned to other admin", query: fmt.Sprintf("assignee_id=%d", fixture.otherAdmin.Id), wantTotal: 0},
		{name: "unassigned after assignment", query: "assignee_id=unassigned", wantTotal: 0},
	} {
		t.Run("admin list filter "+testCase.name, func(t *testing.T) {
			page := requireTicketAPISuccess[ticketTestListPage](t, fixture.request(t, http.MethodGet, "/api/admin/tickets/?"+testCase.query, &fixture.admin, nil)).Data
			assert.Equal(t, testCase.wantTotal, page.Total)
			assert.Len(t, page.Items, testCase.wantTotal)
			if testCase.wantSubject != "" {
				require.NotEmpty(t, page.Items)
				assert.Equal(t, testCase.wantSubject, page.Items[0].Subject)
			}
		})
	}
	requireTicketAPIError(t, fixture.request(t, http.MethodGet, "/api/admin/tickets/?status=unknown", &fixture.admin, nil), http.StatusOK, "Invalid ticket filters")
	requireTicketAPIError(t, fixture.request(t, http.MethodGet, "/api/admin/tickets/?assignee_id=not-a-number", &fixture.admin, nil), http.StatusOK, "Invalid ticket filters")
	requireTicketAPIError(t, fixture.request(t, http.MethodGet, "/api/admin/tickets/99999", &fixture.admin, nil), http.StatusOK, "Ticket not found")
	requireTicketAPIError(t, fixture.request(t, http.MethodPatch, "/api/admin/tickets/99999", &fixture.admin, ticketTestJSON(t, map[string]any{"priority": "low"})), http.StatusOK, "Ticket not found")

	// Quick-reply templates: read for every reader, write for writers.
	createdTemplate := requireTicketAPISuccess[model.SupportTicketReplyTemplate](t, fixture.request(
		t, http.MethodPost, "/api/admin/tickets/reply-templates", &fixture.admin, ticketTestJSON(t, map[string]any{"title": "Troubleshooting", "body": "Share the request ID."}),
	)).Data
	require.Positive(t, createdTemplate.ID)
	assert.Equal(t, fixture.admin.Id, createdTemplate.CreatedBy)

	templates := requireTicketAPISuccess[[]model.SupportTicketReplyTemplate](t, fixture.request(t, http.MethodGet, "/api/admin/tickets/reply-templates", &fixture.readOnlyAdmin, nil)).Data
	require.Len(t, templates, 1)

	updatedTemplate := requireTicketAPISuccess[model.SupportTicketReplyTemplate](t, fixture.request(
		t, http.MethodPut, fmt.Sprintf("/api/admin/tickets/reply-templates/%d", createdTemplate.ID), &fixture.admin,
		ticketTestJSON(t, map[string]any{"title": "Troubleshooting updated", "body": "Share the request ID and time."}),
	)).Data
	assert.Equal(t, "Troubleshooting updated", updatedTemplate.Title)
	assert.Equal(t, "Share the request ID and time.", updatedTemplate.Body)

	// Re-saving unchanged content is a successful no-op, never "not found"
	// (MySQL reports changed rows rather than matched rows for updates).
	unchangedSave := requireTicketAPISuccess[model.SupportTicketReplyTemplate](t, fixture.request(
		t, http.MethodPut, fmt.Sprintf("/api/admin/tickets/reply-templates/%d", createdTemplate.ID), &fixture.admin,
		ticketTestJSON(t, map[string]any{"title": updatedTemplate.Title, "body": updatedTemplate.Body}),
	)).Data
	assert.Equal(t, createdTemplate.ID, unchangedSave.ID)
	assert.Equal(t, updatedTemplate.Title, unchangedSave.Title)

	// Template titles are unique: a conflicting create or update is a client
	// error, not an internal server error.
	requireTicketAPIError(
		t,
		fixture.request(t, http.MethodPost, "/api/admin/tickets/reply-templates", &fixture.admin, ticketTestJSON(t, map[string]any{"title": "Troubleshooting updated", "body": "Duplicate title"})),
		http.StatusOK,
		"Invalid reply template",
	)
	secondTemplate := requireTicketAPISuccess[model.SupportTicketReplyTemplate](t, fixture.request(
		t, http.MethodPost, "/api/admin/tickets/reply-templates", &fixture.admin, ticketTestJSON(t, map[string]any{"title": "Second template", "body": "Body"}),
	)).Data
	requireTicketAPIError(
		t,
		fixture.request(t, http.MethodPut, fmt.Sprintf("/api/admin/tickets/reply-templates/%d", secondTemplate.ID), &fixture.admin, ticketTestJSON(t, map[string]any{"title": "Troubleshooting updated", "body": "Body"})),
		http.StatusOK,
		"Invalid reply template",
	)
	requireTicketAPISuccess[map[string]any](t, fixture.request(t, http.MethodDelete, fmt.Sprintf("/api/admin/tickets/reply-templates/%d", secondTemplate.ID), &fixture.admin, nil))

	requireTicketAPISuccess[map[string]any](t, fixture.request(t, http.MethodDelete, fmt.Sprintf("/api/admin/tickets/reply-templates/%d", createdTemplate.ID), &fixture.admin, nil))
	requireTicketAPIError(t, fixture.request(t, http.MethodDelete, fmt.Sprintf("/api/admin/tickets/reply-templates/%d", createdTemplate.ID), &fixture.admin, nil), http.StatusOK, "Reply template not found")
}

func TestSupportTicketUserStatusFlowAndPagination(t *testing.T) {
	fixture := setupTicketRouterTest(t)
	customer := fixture.customer

	alpha := fixture.createTicket(t, &customer, "Alpha billing question", "billing", "high", "first message")
	beta := fixture.createTicket(t, &customer, "Beta API failure", "api_usage", "normal", "second message")
	gamma := fixture.createTicket(t, &customer, "Gamma account issue", "account", "low", "third message")

	firstPageRecorder := fixture.request(t, http.MethodGet, "/api/tickets?p=1&page_size=2", &customer, nil)
	firstPage := requireTicketAPISuccess[ticketTestListPage](t, firstPageRecorder).Data
	assert.Equal(t, 3, firstPage.Total)
	assert.Equal(t, 1, firstPage.Page)
	assert.Equal(t, 2, firstPage.PageSize)
	require.Len(t, firstPage.Items, 2)
	assert.Equal(t, []int64{gamma.ID, beta.ID}, ticketTestIDs(firstPage.Items))
	assert.Contains(t, firstPageRecorder.Header().Get("Cache-Control"), "no-store")

	secondPage := requireTicketAPISuccess[ticketTestListPage](t, fixture.request(t, http.MethodGet, "/api/tickets?p=2&page_size=2", &customer, nil)).Data
	require.Len(t, secondPage.Items, 1)
	assert.Equal(t, alpha.ID, secondPage.Items[0].ID)

	clamped := requireTicketAPISuccess[ticketTestListPage](t, fixture.request(t, http.MethodGet, "/api/tickets?p=1&page_size=1000", &customer, nil)).Data
	assert.Equal(t, 100, clamped.PageSize)

	for _, testCase := range []struct {
		name   string
		query  string
		wantID []int64
	}{
		{name: "keyword subject", query: "keyword=Alpha", wantID: []int64{alpha.ID}},
		{name: "keyword message body", query: "keyword=second+message", wantID: []int64{beta.ID}},
		{name: "category", query: "category=billing", wantID: []int64{alpha.ID}},
		{name: "category and priority", query: "category=api_usage&priority=normal", wantID: []int64{beta.ID}},
		{name: "priority", query: "priority=low", wantID: []int64{gamma.ID}},
		{name: "no match", query: "keyword=does+not+exist"},
	} {
		t.Run("user list filter "+testCase.name, func(t *testing.T) {
			page := requireTicketAPISuccess[ticketTestListPage](t, fixture.request(t, http.MethodGet, "/api/tickets?"+testCase.query, &customer, nil)).Data
			require.Len(t, page.Items, len(testCase.wantID))
			if len(testCase.wantID) > 0 {
				assert.Equal(t, testCase.wantID, ticketTestIDs(page.Items))
			}
		})
	}
	requireTicketAPIError(t, fixture.request(t, http.MethodGet, "/api/tickets?status=unknown", &customer, nil), http.StatusOK, "Invalid ticket filters")
	requireTicketAPIError(t, fixture.request(t, http.MethodGet, "/api/tickets?assignee_id=1", &customer, nil), http.StatusOK, "Invalid ticket filters")

	// Customers may close and reopen their own tickets, but no other transition.
	requireTicketAPISuccess[map[string]any](t, fixture.request(
		t, http.MethodPatch, fmt.Sprintf("/api/tickets/%d/status", alpha.ID), &customer, ticketTestJSON(t, map[string]any{"status": model.SupportTicketStatusClosed}),
	))
	closedDetail := requireTicketAPISuccess[model.SupportTicketDetail](t, fixture.request(t, http.MethodGet, fmt.Sprintf("/api/tickets/%d", alpha.ID), &customer, nil)).Data
	assert.Equal(t, model.SupportTicketStatusClosed, closedDetail.SupportTicket.Status)

	closedList := requireTicketAPISuccess[ticketTestListPage](t, fixture.request(t, http.MethodGet, "/api/tickets?status=closed", &customer, nil)).Data
	assert.Equal(t, 1, closedList.Total)
	require.Len(t, closedList.Items, 1)
	assert.Equal(t, alpha.ID, closedList.Items[0].ID)

	requireTicketAPIError(
		t,
		fixture.request(t, http.MethodPost, fmt.Sprintf("/api/tickets/%d/replies", alpha.ID), &customer, ticketTestJSON(t, map[string]any{"body": "Replying while closed"})),
		http.StatusOK,
		"This ticket status update is not allowed",
	)
	for _, invalidTransition := range []string{model.SupportTicketStatusResolved, model.SupportTicketStatusWaiting} {
		requireTicketAPIError(
			t,
			fixture.request(t, http.MethodPatch, fmt.Sprintf("/api/tickets/%d/status", alpha.ID), &customer, ticketTestJSON(t, map[string]any{"status": invalidTransition})),
			http.StatusOK,
			"This ticket status update is not allowed",
		)
	}
	requireTicketAPIError(
		t,
		fixture.request(t, http.MethodPatch, fmt.Sprintf("/api/tickets/%d/status", alpha.ID), &customer, ticketTestJSON(t, map[string]any{"status": "reopened"})),
		http.StatusOK,
		"Invalid ticket parameters",
	)

	requireTicketAPISuccess[map[string]any](t, fixture.request(
		t, http.MethodPatch, fmt.Sprintf("/api/tickets/%d/status", alpha.ID), &customer, ticketTestJSON(t, map[string]any{"status": model.SupportTicketStatusOpen}),
	))
	requireTicketAPISuccess[map[string]any](t, fixture.request(
		t, http.MethodPost, fmt.Sprintf("/api/tickets/%d/replies", alpha.ID), &customer, ticketTestJSON(t, map[string]any{"body": "Reopened reply"}),
	))
	reopenedDetail := requireTicketAPISuccess[model.SupportTicketDetail](t, fixture.request(t, http.MethodGet, fmt.Sprintf("/api/tickets/%d", alpha.ID), &customer, nil)).Data
	assert.Equal(t, model.SupportTicketStatusOpen, reopenedDetail.SupportTicket.Status)
	assert.Len(t, reopenedDetail.Messages, 2)
	requireTicketAPISuccess[map[string]any](t, fixture.request(t, http.MethodPost, fmt.Sprintf("/api/tickets/%d/read", alpha.ID), &customer, nil))

	// Creation validation and the default priority.
	requireTicketAPIError(
		t,
		fixture.request(t, http.MethodPost, "/api/tickets", &customer, ticketTestJSON(t, map[string]any{"subject": "Bad category", "category": "invalid", "body": "Body"})),
		http.StatusOK,
		"Invalid ticket parameters",
	)
	requireTicketAPIError(
		t,
		fixture.request(t, http.MethodPost, "/api/tickets", &customer, ticketTestJSON(t, map[string]any{"subject": "  ", "category": model.SupportTicketCategoryOther, "body": "Body"})),
		http.StatusOK,
		"Invalid ticket parameters",
	)
	requireTicketAPIError(
		t,
		fixture.request(t, http.MethodPost, "/api/tickets", &customer, []byte("not-json")),
		http.StatusOK,
		"Invalid ticket parameters",
	)
	defaultPriority := requireTicketAPISuccess[model.SupportTicket](t, fixture.request(
		t, http.MethodPost, "/api/tickets", &customer, ticketTestJSON(t, map[string]any{"subject": "Default priority", "category": model.SupportTicketCategoryOther, "body": "Body"}),
	)).Data
	assert.Equal(t, model.SupportTicketPriorityNormal, defaultPriority.Priority)

	// The newly-created ticket joins the same page contract.
	finalPage := requireTicketAPISuccess[ticketTestListPage](t, fixture.request(t, http.MethodGet, "/api/tickets?p=1&page_size=10", &customer, nil)).Data
	assert.Equal(t, 4, finalPage.Total)
	assert.Len(t, finalPage.Items, 4)
}
