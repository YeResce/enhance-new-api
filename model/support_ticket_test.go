package model

import (
	"fmt"
	"os"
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

type supportTicketUpgradeRecord struct {
	ID    int64  `gorm:"primaryKey"`
	Value string `gorm:"type:varchar(80);not null"`
}

func setupSupportTicketTestDB(t *testing.T) *gorm.DB {
	t.Helper()
	dsn := fmt.Sprintf("file:support_ticket_%s?mode=memory&cache=shared", t.Name())
	db, err := gorm.Open(sqlite.Open(dsn), &gorm.Config{})
	require.NoError(t, err)
	require.NoError(t, db.AutoMigrate(&User{}))
	require.NoError(t, MigrateSupportTickets(db))
	require.NoError(t, MigrateSupportTickets(db))
	t.Cleanup(func() {
		sqlDB, err := db.DB()
		if err == nil {
			_ = sqlDB.Close()
		}
	})

	seedSupportTicketUsers(t, db)
	return db
}

func seedSupportTicketUsers(t *testing.T, db *gorm.DB) []User {
	t.Helper()
	users := []User{
		{Username: "ticket-customer", Password: "unused", Role: common.RoleCommonUser, Status: common.UserStatusEnabled, Group: "default", AffCode: "ticket-customer"},
		{Username: "ticket-other", Password: "unused", Role: common.RoleCommonUser, Status: common.UserStatusEnabled, Group: "default", AffCode: "ticket-other"},
		{Username: "ticket-admin-a", Password: "unused", Role: common.RoleAdminUser, Status: common.UserStatusEnabled, Group: "default", AffCode: "ticket-admin-a"},
		{Username: "ticket-admin-b", Password: "unused", Role: common.RoleAdminUser, Status: common.UserStatusEnabled, Group: "default", AffCode: "ticket-admin-b"},
	}
	require.NoError(t, db.Create(&users).Error)
	return users
}

func TestSupportTicketMigrationDatabaseMatrix(t *testing.T) {
	for _, dialect := range []string{"sqlite", "mysql", "postgres"} {
		t.Run(dialect, func(t *testing.T) {
			var driver gorm.Dialector
			switch dialect {
			case "sqlite":
				driver = sqlite.Open(fmt.Sprintf("file:ticket_migration_%d?mode=memory&cache=shared", time.Now().UnixNano()))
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
				driver = postgres.New(postgres.Config{DSN: dsn, PreferSimpleProtocol: true})
			}

			prefix := fmt.Sprintf("ticket_%d_", time.Now().UnixNano())
			db, err := gorm.Open(driver, &gorm.Config{
				NamingStrategy: schema.NamingStrategy{TablePrefix: prefix},
			})
			require.NoError(t, err)
			sqlDB, err := db.DB()
			require.NoError(t, err)
			t.Cleanup(func() { assert.NoError(t, sqlDB.Close()) })

			versionSQL := "SELECT version()"
			if dialect == "sqlite" {
				versionSQL = "SELECT sqlite_version()"
			}
			var version string
			require.NoError(t, db.Raw(versionSQL).Scan(&version).Error)
			t.Logf("database version: %s", version)

			require.NoError(t, db.AutoMigrate(&User{}))
			legacyUser := User{
				Username: "ticket-migration-customer", Password: "unused",
				Role: common.RoleCommonUser, Status: common.UserStatusEnabled,
				Group: "default", AffCode: "ticket-migration-customer",
			}
			require.NoError(t, db.Create(&legacyUser).Error)

			t.Cleanup(func() {
				assert.NoError(t, db.Migrator().DropTable(
					&SupportTicketReplyTemplate{}, &SupportTicketRead{},
					&SupportTicketMessage{}, &SupportTicket{}, &User{},
				))
			})

			recorder := &migrationSQLRecorder{}
			db = db.Session(&gorm.Session{Logger: recorder})
			require.NoError(t, MigrateSupportTickets(db))
			recorder.reset()
			require.NoError(t, MigrateSupportTickets(db))
			assert.Empty(t, recorder.schemaMutations())
			assert.True(t, db.Migrator().HasTable(&SupportTicket{}))
			assert.True(t, db.Migrator().HasTable(&SupportTicketMessage{}))
			assert.True(t, db.Migrator().HasTable(&SupportTicketRead{}))
			assert.True(t, db.Migrator().HasTable(&SupportTicketReplyTemplate{}))
			assert.True(t, db.Migrator().HasIndex(&SupportTicket{}, "idx_support_tickets_user_updated"))

			var preserved User
			require.NoError(t, db.First(&preserved, legacyUser.Id).Error)
			assert.Equal(t, legacyUser.Username, preserved.Username)
			require.NoError(t, db.Create(&SupportTicketReplyTemplate{
				Title: "Shared reply", Body: "Please provide the request ID.", CreatedBy: 1,
			}).Error)
			assert.Error(t, db.Create(&SupportTicketReplyTemplate{
				Title: "Shared reply", Body: "Another response.", CreatedBy: 1,
			}).Error)
		})
	}
}

func TestSupportTicketWorkflowProtectsOwnershipAndPrivateNotes(t *testing.T) {
	db := setupSupportTicketTestDB(t)
	var users []User
	require.NoError(t, db.Order("id ASC").Find(&users).Error)
	customerID, otherID := users[0].Id, users[1].Id
	adminAID, adminBID := users[2].Id, users[3].Id

	ticket, err := CreateSupportTicket(db, customerID, common.RoleCommonUser, CreateSupportTicketRequest{
		Subject: "Login issue", Category: SupportTicketCategoryAccount, Priority: SupportTicketPriorityNormal, Body: "I cannot sign in.",
	})
	require.NoError(t, err)
	assert.Equal(t, SupportTicketStatusOpen, ticket.Status)
	_, err = CreateSupportTicket(db, otherID, common.RoleCommonUser, CreateSupportTicketRequest{
		Subject: "Other account", Category: SupportTicketCategoryAccount, Priority: SupportTicketPriorityNormal, Body: "I also cannot sign in.",
	})
	require.NoError(t, err)
	pageOne, total, err := ListSupportTickets(db, SupportTicketListQuery{Admin: true, Page: 1, PageSize: 1})
	require.NoError(t, err)
	require.EqualValues(t, 2, total)
	require.Len(t, pageOne, 1)
	pageTwo, _, err := ListSupportTickets(db, SupportTicketListQuery{Admin: true, Page: 2, PageSize: 1})
	require.NoError(t, err)
	require.Len(t, pageTwo, 1)
	assert.NotEqual(t, pageOne[0].ID, pageTwo[0].ID)

	_, err = GetSupportTicket(db, ticket.ID, otherID, false)
	assert.ErrorIs(t, err, ErrSupportTicketNotFound)
	assert.ErrorIs(t, MarkSupportTicketRead(db, ticket.ID, otherID, false), ErrSupportTicketNotFound)
	assert.ErrorIs(t, AddSupportTicketMessage(
		db, ticket.ID, otherID, common.RoleCommonUser, false, SupportTicketVisibilityPublic, "Unauthorized reply.",
	), ErrSupportTicketNotFound)

	require.NoError(t, AddSupportTicketMessage(db, ticket.ID, adminAID, common.RoleAdminUser, true, SupportTicketVisibilityNote, "Check the account record."))
	userDetail, err := GetSupportTicket(db, ticket.ID, customerID, false)
	require.NoError(t, err)
	require.Len(t, userDetail.Messages, 1)
	assert.Equal(t, "I cannot sign in.", userDetail.Messages[0].Body)
	assert.Equal(t, "", userDetail.Username)

	adminDetail, err := GetSupportTicket(db, ticket.ID, adminAID, true)
	require.NoError(t, err)
	require.Len(t, adminDetail.Messages, 2)
	assert.Equal(t, "Check the account record.", adminDetail.Messages[1].Body)
	assert.Equal(t, users[0].Username, adminDetail.Username)

	require.NoError(t, MarkSupportTicketRead(db, ticket.ID, customerID, false))
	userItems, total, err := ListSupportTickets(db, SupportTicketListQuery{ViewerID: customerID, Keyword: "sign in", Page: 1, PageSize: 10})
	require.NoError(t, err)
	require.EqualValues(t, 1, total)
	require.Len(t, userItems, 1)
	assert.False(t, userItems[0].Unread)
	adminItems, _, err := ListSupportTickets(db, SupportTicketListQuery{ViewerID: adminBID, Admin: true, Keyword: "ticket-customer", Page: 1, PageSize: 10})
	require.NoError(t, err)
	require.Len(t, adminItems, 1)
	assert.True(t, adminItems[0].Unread)
	assert.Equal(t, users[0].Username, adminItems[0].Username)
	assert.Equal(t, "Check the account record.", adminItems[0].LastMessage)

	require.NoError(t, MarkSupportTicketRead(db, ticket.ID, adminAID, true))
	adminAItems, _, err := ListSupportTickets(db, SupportTicketListQuery{ViewerID: adminAID, Admin: true, Keyword: "Login issue", Page: 1, PageSize: 10})
	require.NoError(t, err)
	require.Len(t, adminAItems, 1)
	assert.False(t, adminAItems[0].Unread)

	require.NoError(t, AddSupportTicketMessage(db, ticket.ID, adminAID, common.RoleAdminUser, true, SupportTicketVisibilityPublic, "Please try again."))
	var stored SupportTicket
	require.NoError(t, db.First(&stored, ticket.ID).Error)
	assert.Equal(t, SupportTicketStatusWaiting, stored.Status)

	require.NoError(t, AddSupportTicketMessage(db, ticket.ID, customerID, common.RoleCommonUser, false, SupportTicketVisibilityPublic, "That fixed it."))
	require.NoError(t, db.First(&stored, ticket.ID).Error)
	assert.Equal(t, SupportTicketStatusOpen, stored.Status)

	closed := SupportTicketStatusClosed
	require.NoError(t, UpdateSupportTicket(db, ticket.ID, SupportTicketUpdate{Status: &closed}, false, customerID))
	err = AddSupportTicketMessage(db, ticket.ID, customerID, common.RoleCommonUser, false, SupportTicketVisibilityPublic, "One more question.")
	assert.ErrorIs(t, err, ErrSupportTicketInvalidStatus)

	adminItems, _, err = ListSupportTickets(db, SupportTicketListQuery{ViewerID: adminBID, Admin: true, Keyword: "Login issue", Status: SupportTicketStatusClosed, Page: 1, PageSize: 10})
	require.NoError(t, err)
	require.Len(t, adminItems, 1)
}

func TestSupportTicketAssignmentAndReplyTemplates(t *testing.T) {
	db := setupSupportTicketTestDB(t)
	var users []User
	require.NoError(t, db.Order("id ASC").Find(&users).Error)
	ticket, err := CreateSupportTicket(db, users[0].Id, common.RoleCommonUser, CreateSupportTicketRequest{
		Subject: "API issue", Category: SupportTicketCategoryAPI, Priority: SupportTicketPriorityHigh, Body: "A request failed.",
	})
	require.NoError(t, err)

	assigneeID := users[2].Id
	require.NoError(t, UpdateSupportTicket(db, ticket.ID, SupportTicketUpdate{AssigneeID: &assigneeID}, true, users[2].Id))
	assignedItems, assignedTotal, err := ListSupportTickets(db, SupportTicketListQuery{
		Admin: true, AssigneeID: &assigneeID, Page: 1, PageSize: 10,
	})
	require.NoError(t, err)
	require.EqualValues(t, 1, assignedTotal)
	require.Len(t, assignedItems, 1)
	var stored SupportTicket
	require.NoError(t, db.First(&stored, ticket.ID).Error)
	require.NotNil(t, stored.AssigneeID)
	assert.Equal(t, assigneeID, *stored.AssigneeID)
	invalidAssigneeID := 9999
	err = UpdateSupportTicket(db, ticket.ID, SupportTicketUpdate{AssigneeID: &invalidAssigneeID}, true, users[2].Id)
	assert.ErrorIs(t, err, ErrSupportTicketInvalidAssignee)

	template := &SupportTicketReplyTemplate{Title: "Troubleshooting", Body: "Please share the request ID.", CreatedBy: users[2].Id}
	require.NoError(t, SaveSupportTicketReplyTemplate(db, template))
	require.NotZero(t, template.ID)
	template.Body = "Please share the request ID and approximate time."
	require.NoError(t, SaveSupportTicketReplyTemplate(db, template))
	templates, err := ListSupportTicketReplyTemplates(db)
	require.NoError(t, err)
	require.Len(t, templates, 1)
	assert.Equal(t, template.Body, templates[0].Body)
	require.NoError(t, DeleteSupportTicketReplyTemplate(db, template.ID))
	err = DeleteSupportTicketReplyTemplate(db, template.ID)
	assert.ErrorIs(t, err, ErrSupportTicketTemplateNotFound)
}

func TestSupportTicketRejectsInvalidInputAndTransitions(t *testing.T) {
	db := setupSupportTicketTestDB(t)
	var users []User
	require.NoError(t, db.Order("id ASC").Find(&users).Error)
	_, err := CreateSupportTicket(db, users[0].Id, common.RoleCommonUser, CreateSupportTicketRequest{
		Subject: "Invalid", Category: "unknown", Priority: SupportTicketPriorityNormal, Body: "Body",
	})
	assert.ErrorIs(t, err, ErrSupportTicketInvalid)

	ticket, err := CreateSupportTicket(db, users[0].Id, common.RoleCommonUser, CreateSupportTicketRequest{
		Subject: "Valid", Category: SupportTicketCategoryOther, Priority: SupportTicketPriorityNormal, Body: "Body",
	})
	require.NoError(t, err)
	resolved := SupportTicketStatusResolved
	err = UpdateSupportTicket(db, ticket.ID, SupportTicketUpdate{Status: &resolved}, false, users[0].Id)
	assert.ErrorIs(t, err, ErrSupportTicketInvalidStatus)
	open := SupportTicketStatusOpen
	err = UpdateSupportTicket(db, ticket.ID, SupportTicketUpdate{Status: &open}, false, users[1].Id)
	assert.ErrorIs(t, err, ErrSupportTicketNotFound)

	closed := SupportTicketStatusClosed
	require.NoError(t, UpdateSupportTicket(db, ticket.ID, SupportTicketUpdate{Status: &closed}, false, users[0].Id))
	require.NoError(t, UpdateSupportTicket(db, ticket.ID, SupportTicketUpdate{Status: &open}, false, users[0].Id))
	assert.ErrorIs(t, UpdateSupportTicket(db, ticket.ID, SupportTicketUpdate{Unassign: true}, false, users[0].Id), ErrSupportTicketInvalid)
}

// TestSupportTicketWorkflowDatabaseMatrix exercises the ticket read/write paths
// that rely on dialect-sensitive SQL (raw EXISTS/LIKE subqueries, boolean
// parameters, per-reader unread cursors, duplicate-key reporting and
// rows-affected semantics) against every supported engine. MySQL and PostgreSQL
// subtests are skipped unless the corresponding DSN environment variable is set.
func TestSupportTicketWorkflowDatabaseMatrix(t *testing.T) {
	for _, dialect := range []string{"sqlite", "mysql", "postgres"} {
		t.Run(dialect, func(t *testing.T) {
			var driver gorm.Dialector
			switch dialect {
			case "sqlite":
				driver = sqlite.Open(fmt.Sprintf("file:ticket_workflow_%d?mode=memory&cache=shared", time.Now().UnixNano()))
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
				driver = postgres.New(postgres.Config{DSN: dsn, PreferSimpleProtocol: true})
			}

			db, err := gorm.Open(driver, &gorm.Config{})
			require.NoError(t, err)
			sqlDB, err := db.DB()
			require.NoError(t, err)
			t.Cleanup(func() { assert.NoError(t, sqlDB.Close()) })

			tables := []any{&SupportTicketReplyTemplate{}, &SupportTicketRead{}, &SupportTicketMessage{}, &SupportTicket{}, &User{}}
			// A shared matrix database can keep unrelated prefixed tables from
			// other tests; only the default-named ticket tables are reset here.
			require.NoError(t, db.Migrator().DropTable(tables...))
			t.Cleanup(func() { assert.NoError(t, db.Migrator().DropTable(tables...)) })
			require.NoError(t, db.AutoMigrate(&User{}))
			require.NoError(t, MigrateSupportTickets(db))

			versionSQL := "SELECT version()"
			if dialect == "sqlite" {
				versionSQL = "SELECT sqlite_version()"
			}
			var version string
			require.NoError(t, db.Raw(versionSQL).Scan(&version).Error)
			t.Logf("database version: %s", version)

			users := seedSupportTicketUsers(t, db)
			customerID, otherID := users[0].Id, users[1].Id
			adminAID, adminBID := users[2].Id, users[3].Id

			ticket, err := CreateSupportTicket(db, customerID, common.RoleCommonUser, CreateSupportTicketRequest{
				Subject: "Workflow across engines", Category: SupportTicketCategoryAPI,
				Priority: SupportTicketPriorityHigh, Body: "First public message.",
			})
			require.NoError(t, err)
			_, err = CreateSupportTicket(db, otherID, common.RoleCommonUser, CreateSupportTicketRequest{
				Subject: "Other customer ticket", Category: SupportTicketCategoryOther,
				Priority: SupportTicketPriorityNormal, Body: "Other customer message.",
			})
			require.NoError(t, err)

			// Raw list SQL: keyword EXISTS over public messages, customer join,
			// last-message subquery and the unread boolean expression.
			userItems, total, err := ListSupportTickets(db, SupportTicketListQuery{
				ViewerID: customerID, Keyword: "First public", Page: 1, PageSize: 10,
			})
			require.NoError(t, err)
			require.EqualValues(t, 1, total)
			require.Len(t, userItems, 1)
			assert.Equal(t, "First public message.", userItems[0].LastMessage)
			assert.False(t, userItems[0].Unread)

			adminItems, adminTotal, err := ListSupportTickets(db, SupportTicketListQuery{
				ViewerID: adminAID, Admin: true, Keyword: users[0].Username, Page: 1, PageSize: 10,
			})
			require.NoError(t, err)
			require.EqualValues(t, 1, adminTotal)
			require.Len(t, adminItems, 1)
			assert.Equal(t, users[0].Username, adminItems[0].Username)
			assert.True(t, adminItems[0].Unread)

			require.NoError(t, AddSupportTicketMessage(db, ticket.ID, adminAID, common.RoleAdminUser, true, SupportTicketVisibilityNote, "Internal engine note."))
			require.NoError(t, AddSupportTicketMessage(db, ticket.ID, adminAID, common.RoleAdminUser, true, SupportTicketVisibilityPublic, "Public engine reply."))

			noteItems, _, err := ListSupportTickets(db, SupportTicketListQuery{
				ViewerID: adminBID, Admin: true, Keyword: "Internal engine note", Page: 1, PageSize: 10,
			})
			require.NoError(t, err)
			require.Len(t, noteItems, 1)

			userDetail, err := GetSupportTicket(db, ticket.ID, customerID, false)
			require.NoError(t, err)
			require.Len(t, userDetail.Messages, 2)
			assert.Equal(t, "Public engine reply.", userDetail.Messages[1].Body)

			userItems, _, err = ListSupportTickets(db, SupportTicketListQuery{ViewerID: customerID, Page: 1, PageSize: 10})
			require.NoError(t, err)
			require.Len(t, userItems, 1)
			assert.True(t, userItems[0].Unread)
			assert.Equal(t, "Public engine reply.", userItems[0].LastMessage)

			require.NoError(t, MarkSupportTicketRead(db, ticket.ID, customerID, false))
			userItems, _, err = ListSupportTickets(db, SupportTicketListQuery{ViewerID: customerID, Page: 1, PageSize: 10})
			require.NoError(t, err)
			require.Len(t, userItems, 1)
			assert.False(t, userItems[0].Unread)

			status := SupportTicketStatusWaiting
			assigneeID := adminAID
			require.NoError(t, UpdateSupportTicket(db, ticket.ID, SupportTicketUpdate{Status: &status, AssigneeID: &assigneeID}, true, adminAID))
			assignedItems, assignedTotal, err := ListSupportTickets(db, SupportTicketListQuery{
				Admin: true, AssigneeID: &assigneeID, Status: SupportTicketStatusWaiting, Page: 1, PageSize: 10,
			})
			require.NoError(t, err)
			require.EqualValues(t, 1, assignedTotal)
			require.Len(t, assignedItems, 1)
			require.NotNil(t, assignedItems[0].AssigneeID)
			assert.Equal(t, adminAID, *assignedItems[0].AssigneeID)
			assert.Equal(t, users[2].Username, assignedItems[0].AssigneeName)

			// Duplicate-title mapping depends on driver error strings and the
			// unchanged-save path depends on rows-affected semantics.
			template := &SupportTicketReplyTemplate{Title: "Engine template", Body: "Original body.", CreatedBy: adminAID}
			require.NoError(t, SaveSupportTicketReplyTemplate(db, template))
			assert.ErrorIs(t, SaveSupportTicketReplyTemplate(db, &SupportTicketReplyTemplate{
				Title: "Engine template", Body: "Duplicate title.", CreatedBy: adminAID,
			}), ErrSupportTicketTemplateDuplicate)
			require.NoError(t, SaveSupportTicketReplyTemplate(db, template))
			templates, err := ListSupportTicketReplyTemplates(db)
			require.NoError(t, err)
			require.Len(t, templates, 1)
			assert.Equal(t, "Original body.", templates[0].Body)
			require.NoError(t, DeleteSupportTicketReplyTemplate(db, template.ID))
			assert.ErrorIs(t, DeleteSupportTicketReplyTemplate(db, template.ID), ErrSupportTicketTemplateNotFound)
		})
	}
}

func TestSupportTicketReadCursorNeverMovesBackwards(t *testing.T) {
	db := setupSupportTicketTestDB(t)
	var users []User
	require.NoError(t, db.Order("id ASC").Find(&users).Error)
	ticket, err := CreateSupportTicket(db, users[0].Id, common.RoleCommonUser, CreateSupportTicketRequest{
		Subject: "Read state", Category: SupportTicketCategoryOther, Priority: SupportTicketPriorityNormal, Body: "First message",
	})
	require.NoError(t, err)
	require.NoError(t, AddSupportTicketMessage(db, ticket.ID, users[2].Id, common.RoleAdminUser, true, SupportTicketVisibilityPublic, "Second message"))

	read := SupportTicketRead{
		TicketID: ticket.ID, ReaderID: users[0].Id, LastReadMessageID: 10000,
	}
	require.NoError(t, db.Create(&read).Error)
	require.NoError(t, MarkSupportTicketRead(db, ticket.ID, users[0].Id, false))

	var stored SupportTicketRead
	require.NoError(t, db.First(&stored, "ticket_id = ? AND reader_id = ?", ticket.ID, users[0].Id).Error)
	assert.EqualValues(t, 10000, stored.LastReadMessageID)
}
