package model

import (
	"errors"
	"fmt"
	"strings"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

const (
	SupportTicketCategoryAccount = "account"
	SupportTicketCategoryBilling = "billing"
	SupportTicketCategoryAPI     = "api_usage"
	SupportTicketCategoryBug     = "bug_report"
	SupportTicketCategoryOther   = "other"

	SupportTicketPriorityLow    = "low"
	SupportTicketPriorityNormal = "normal"
	SupportTicketPriorityHigh   = "high"
	SupportTicketPriorityUrgent = "urgent"

	SupportTicketStatusOpen       = "open"
	SupportTicketStatusWaiting    = "waiting_user"
	SupportTicketStatusResolved   = "resolved"
	SupportTicketStatusClosed     = "closed"
	SupportTicketVisibilityPublic = "public"
	SupportTicketVisibilityNote   = "internal"

	SupportTicketMessageMaxLength = 10000
	SupportTicketSubjectMaxLength = 200
	SupportTicketTemplateMaxTitle = 80
	SupportTicketTemplateMaxBody  = 2000
)

var (
	ErrSupportTicketNotFound         = errors.New("Ticket not found")
	ErrSupportTicketInvalid          = errors.New("Invalid ticket parameters")
	ErrSupportTicketInvalidStatus    = errors.New("Invalid ticket status transition")
	ErrSupportTicketInvalidAssignee  = errors.New("Assignee must be an active administrator")
	ErrSupportTicketTemplateNotFound = errors.New("Reply template not found")
	// ErrSupportTicketTemplateDuplicate keeps the unique title constraint a
	// client error instead of leaking a driver-level internal failure.
	ErrSupportTicketTemplateDuplicate = errors.New("Reply template title already exists")
)

type SupportTicket struct {
	ID         int64  `json:"id" gorm:"primaryKey"`
	UserID     int    `json:"user_id" gorm:"not null;index:idx_support_tickets_user_updated,priority:1"`
	Subject    string `json:"subject" gorm:"type:varchar(200);not null"`
	Category   string `json:"category" gorm:"type:varchar(32);not null;index"`
	Priority   string `json:"priority" gorm:"type:varchar(16);not null;index"`
	Status     string `json:"status" gorm:"type:varchar(16);not null;index:idx_support_tickets_status_updated,priority:1"`
	AssigneeID *int   `json:"assignee_id,omitempty" gorm:"index"`
	CreatedAt  int64  `json:"created_at" gorm:"autoCreateTime;index"`
	UpdatedAt  int64  `json:"updated_at" gorm:"autoUpdateTime;index:idx_support_tickets_user_updated,priority:2;index:idx_support_tickets_status_updated,priority:2"`
}

type SupportTicketMessage struct {
	ID         int64  `json:"id" gorm:"primaryKey"`
	TicketID   int64  `json:"ticket_id" gorm:"not null;index:idx_support_ticket_messages_ticket_id"`
	AuthorID   int    `json:"author_id" gorm:"not null;index"`
	AuthorRole int    `json:"author_role" gorm:"not null"`
	Visibility string `json:"visibility" gorm:"type:varchar(16);not null;index:idx_support_ticket_messages_visibility"`
	Body       string `json:"body" gorm:"type:text;not null"`
	CreatedAt  int64  `json:"created_at" gorm:"autoCreateTime;index:idx_support_ticket_messages_ticket_id,priority:2"`
}

type SupportTicketRead struct {
	TicketID          int64 `json:"ticket_id" gorm:"primaryKey;autoIncrement:false"`
	ReaderID          int   `json:"reader_id" gorm:"primaryKey;autoIncrement:false"`
	LastReadMessageID int64 `json:"last_read_message_id" gorm:"not null;default:0"`
	UpdatedAt         int64 `json:"updated_at" gorm:"autoUpdateTime"`
}

type SupportTicketReplyTemplate struct {
	ID        int64  `json:"id" gorm:"primaryKey"`
	Title     string `json:"title" gorm:"type:varchar(80);not null;uniqueIndex"`
	Body      string `json:"body" gorm:"type:text;not null"`
	CreatedBy int    `json:"created_by" gorm:"not null"`
	CreatedAt int64  `json:"created_at" gorm:"autoCreateTime"`
	UpdatedAt int64  `json:"updated_at" gorm:"autoUpdateTime"`
}

type SupportTicketListItem struct {
	SupportTicket `gorm:"embedded"`
	Username      string `json:"username,omitempty" gorm:"column:username"`
	AssigneeName  string `json:"assignee_name,omitempty" gorm:"column:assignee_name"`
	LastMessage   string `json:"last_message,omitempty" gorm:"column:last_message"`
	Unread        bool   `json:"unread" gorm:"column:unread"`
}

type SupportTicketListQuery struct {
	ViewerID   int
	Admin      bool
	Page       int
	PageSize   int
	Keyword    string
	Status     string
	Category   string
	Priority   string
	AssigneeID *int
	Unassigned bool
}

type CreateSupportTicketRequest struct {
	Subject  string
	Category string
	Priority string
	Body     string
}

type SupportTicketDetail struct {
	SupportTicket SupportTicket          `json:"ticket"`
	Messages      []SupportTicketMessage `json:"messages"`
	Username      string                 `json:"username,omitempty"`
	AssigneeName  string                 `json:"assignee_name,omitempty"`
	Appeal        *SupportTicketAppeal   `json:"appeal,omitempty"`
}

type SupportTicketAppeal struct {
	ID           int64  `json:"id"`
	Reason       string `json:"reason"`
	Decision     string `json:"decision,omitempty"`
	DecisionNote string `json:"decision_note,omitempty"`
	Active       bool   `json:"active"`
}

type SupportTicketUpdate struct {
	Status     *string
	Priority   *string
	AssigneeID *int
	Unassign   bool
}

func MigrateSupportTickets(db *gorm.DB) error {
	return db.AutoMigrate(
		&SupportTicket{},
		&SupportTicketMessage{},
		&SupportTicketRead{},
		&SupportTicketReplyTemplate{},
		&AccountBan{},
	)
}

func CreateSupportTicket(db *gorm.DB, userID, authorRole int, request CreateSupportTicketRequest) (*SupportTicket, error) {
	request.Subject = strings.TrimSpace(request.Subject)
	request.Body = strings.TrimSpace(request.Body)
	if userID <= 0 || !validSupportTicketSubject(request.Subject) ||
		!validSupportTicketCategory(request.Category) || !validSupportTicketPriority(request.Priority) ||
		!validSupportTicketBody(request.Body) {
		return nil, ErrSupportTicketInvalid
	}

	ticket := &SupportTicket{
		UserID:   userID,
		Subject:  request.Subject,
		Category: request.Category,
		Priority: request.Priority,
		Status:   SupportTicketStatusOpen,
	}
	err := db.Transaction(func(tx *gorm.DB) error {
		if err := tx.Create(ticket).Error; err != nil {
			return err
		}
		message := SupportTicketMessage{
			TicketID:   ticket.ID,
			AuthorID:   userID,
			AuthorRole: authorRole,
			Visibility: SupportTicketVisibilityPublic,
			Body:       request.Body,
		}
		if err := tx.Create(&message).Error; err != nil {
			return err
		}
		return tx.Model(ticket).Update("updated_at", message.CreatedAt).Error
	})
	if err != nil {
		return nil, err
	}
	return ticket, nil
}

func ListSupportTickets(db *gorm.DB, query SupportTicketListQuery) ([]SupportTicketListItem, int64, error) {
	if query.Page < 1 {
		query.Page = 1
	}
	if query.PageSize < 1 {
		query.PageSize = common.ItemsPerPage
	}
	if query.PageSize > 100 {
		query.PageSize = 100
	}

	base := db.Model(&SupportTicket{})
	if !query.Admin {
		base = base.Where("support_tickets.user_id = ?", query.ViewerID)
	}
	if query.Status != "" {
		base = base.Where("support_tickets.status = ?", query.Status)
	}
	if query.Category != "" {
		base = base.Where("support_tickets.category = ?", query.Category)
	}
	if query.Priority != "" {
		base = base.Where("support_tickets.priority = ?", query.Priority)
	}
	if query.AssigneeID != nil {
		base = base.Where("support_tickets.assignee_id = ?", *query.AssigneeID)
	}
	if query.Unassigned {
		base = base.Where("support_tickets.assignee_id IS NULL")
	}
	if keyword := strings.TrimSpace(query.Keyword); keyword != "" {
		pattern := "%" + keyword + "%"
		if query.Admin {
			base = base.Where(
				"(support_tickets.subject LIKE ? OR EXISTS (SELECT 1 FROM support_ticket_messages AS search_messages WHERE search_messages.ticket_id = support_tickets.id AND search_messages.body LIKE ?) OR EXISTS (SELECT 1 FROM users AS search_user WHERE search_user.id = support_tickets.user_id AND search_user.username LIKE ?))",
				pattern, pattern, pattern,
			)
		} else {
			base = base.Where(
				"(support_tickets.subject LIKE ? OR EXISTS (SELECT 1 FROM support_ticket_messages AS search_messages WHERE search_messages.ticket_id = support_tickets.id AND search_messages.visibility = ? AND search_messages.body LIKE ?))",
				pattern,
				SupportTicketVisibilityPublic,
				pattern,
			)
		}
	}

	var total int64
	if err := base.Session(&gorm.Session{}).Count(&total).Error; err != nil {
		return nil, 0, err
	}

	visibilityFilter := ""
	if !query.Admin {
		visibilityFilter = " AND latest_message.visibility = 'public'"
	}
	unread := fmt.Sprintf(`EXISTS (
		SELECT 1 FROM support_ticket_messages AS unread_message
		LEFT JOIN support_ticket_reads AS ticket_read
			ON ticket_read.ticket_id = unread_message.ticket_id AND ticket_read.reader_id = ?
		WHERE unread_message.ticket_id = support_tickets.id
			AND unread_message.id > COALESCE(ticket_read.last_read_message_id, 0)
			AND unread_message.author_id <> ?
			AND (? OR unread_message.visibility = '%s')
	) AS unread`, SupportTicketVisibilityPublic)
	lastMessage := fmt.Sprintf(`(
		SELECT latest_message.body FROM support_ticket_messages AS latest_message
		WHERE latest_message.ticket_id = support_tickets.id%s
		ORDER BY latest_message.id DESC LIMIT 1
	) AS last_message`, visibilityFilter)
	queryBuilder := base.Session(&gorm.Session{}).
		Joins("LEFT JOIN users AS ticket_user ON ticket_user.id = support_tickets.user_id").
		Joins("LEFT JOIN users AS ticket_assignee ON ticket_assignee.id = support_tickets.assignee_id").
		Select("support_tickets.*, "+unread+", "+lastMessage+", ticket_user.username AS username, ticket_assignee.username AS assignee_name", query.ViewerID, query.ViewerID, query.Admin).
		Order("support_tickets.updated_at DESC, support_tickets.id DESC").
		Limit(query.PageSize).
		Offset((query.Page - 1) * query.PageSize)
	var items []SupportTicketListItem
	if err := queryBuilder.Find(&items).Error; err != nil {
		return nil, 0, err
	}
	return items, total, nil
}

func GetSupportTicket(db *gorm.DB, ticketID int64, viewerID int, admin bool) (*SupportTicketDetail, error) {
	var ticket SupportTicket
	query := db.Where("id = ?", ticketID)
	if !admin {
		query = query.Where("user_id = ?", viewerID)
	}
	if err := query.First(&ticket).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, ErrSupportTicketNotFound
		}
		return nil, err
	}

	messageQuery := db.Where("ticket_id = ?", ticketID).Order("id ASC")
	if !admin {
		messageQuery = messageQuery.Where("visibility = ?", SupportTicketVisibilityPublic)
	}
	var messages []SupportTicketMessage
	if err := messageQuery.Find(&messages).Error; err != nil {
		return nil, err
	}
	detail := &SupportTicketDetail{SupportTicket: ticket, Messages: messages}
	var appeal AccountBan
	if err := db.Where("ticket_id = ?", ticketID).First(&appeal).Error; err == nil {
		detail.Appeal = &SupportTicketAppeal{
			ID: appeal.ID, Reason: appeal.Reason, Decision: appeal.Decision,
			DecisionNote: appeal.DecisionNote, Active: appeal.ReleasedAt == 0,
		}
	} else if !errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, err
	}
	if admin {
		var owner User
		if err := db.Select("id", "username").First(&owner, ticket.UserID).Error; err != nil && !errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, err
		} else if err == nil {
			detail.Username = owner.Username
		}
		if ticket.AssigneeID != nil {
			var assignee User
			if err := db.Select("id", "username").First(&assignee, *ticket.AssigneeID).Error; err != nil && !errors.Is(err, gorm.ErrRecordNotFound) {
				return nil, err
			} else if err == nil {
				detail.AssigneeName = assignee.Username
			}
		}
	}
	return detail, nil
}

func MarkSupportTicketRead(db *gorm.DB, ticketID int64, readerID int, admin bool) error {
	return db.Transaction(func(tx *gorm.DB) error {
		var ticket SupportTicket
		query := tx.Select("id").Where("id = ?", ticketID)
		if !admin {
			query = query.Where("user_id = ?", readerID)
		}
		if err := query.First(&ticket).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrSupportTicketNotFound
			}
			return err
		}

		messageQuery := tx.Model(&SupportTicketMessage{}).Where("ticket_id = ?", ticketID)
		if !admin {
			messageQuery = messageQuery.Where("visibility = ?", SupportTicketVisibilityPublic)
		}
		var lastMessageID int64
		if err := messageQuery.Select("COALESCE(MAX(id), 0)").Scan(&lastMessageID).Error; err != nil {
			return err
		}

		read := SupportTicketRead{TicketID: ticketID, ReaderID: readerID, LastReadMessageID: lastMessageID}
		if err := tx.Clauses(clause.OnConflict{
			Columns:   []clause.Column{{Name: "ticket_id"}, {Name: "reader_id"}},
			DoNothing: true,
		}).Create(&read).Error; err != nil {
			return err
		}
		var existing SupportTicketRead
		if err := lockForUpdate(tx.Where("ticket_id = ? AND reader_id = ?", ticketID, readerID)).First(&existing).Error; err != nil {
			return err
		}
		if existing.LastReadMessageID >= lastMessageID {
			return nil
		}
		return tx.Model(&existing).Updates(map[string]any{
			"last_read_message_id": lastMessageID,
			"updated_at":           common.GetTimestamp(),
		}).Error
	})
}

func AddSupportTicketMessage(db *gorm.DB, ticketID int64, authorID, authorRole int, admin bool, visibility, body string) error {
	body = strings.TrimSpace(body)
	if ticketID <= 0 || authorID <= 0 || !validSupportTicketBody(body) {
		return ErrSupportTicketInvalid
	}
	if admin && visibility != SupportTicketVisibilityPublic && visibility != SupportTicketVisibilityNote {
		return ErrSupportTicketInvalid
	}
	if !admin && visibility != SupportTicketVisibilityPublic {
		return ErrSupportTicketInvalid
	}

	return db.Transaction(func(tx *gorm.DB) error {
		var ticket SupportTicket
		query := tx.Where("id = ?", ticketID)
		if !admin {
			query = query.Where("user_id = ?", authorID)
		}
		if err := lockForUpdate(query).First(&ticket).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrSupportTicketNotFound
			}
			return err
		}
		if ticket.Status == SupportTicketStatusClosed && !admin {
			return ErrSupportTicketInvalidStatus
		}

		message := SupportTicketMessage{
			TicketID:   ticketID,
			AuthorID:   authorID,
			AuthorRole: authorRole,
			Visibility: visibility,
			Body:       body,
		}
		if err := tx.Create(&message).Error; err != nil {
			return err
		}
		updates := map[string]any{"updated_at": message.CreatedAt}
		if visibility == SupportTicketVisibilityPublic {
			if admin {
				updates["status"] = SupportTicketStatusWaiting
			} else {
				updates["status"] = SupportTicketStatusOpen
			}
		}
		return tx.Model(&ticket).Updates(updates).Error
	})
}

func UpdateSupportTicket(db *gorm.DB, ticketID int64, update SupportTicketUpdate, admin bool, viewerID int) error {
	if ticketID <= 0 || (!admin && update.Status == nil) {
		return ErrSupportTicketInvalid
	}
	if update.Priority != nil && !validSupportTicketPriority(*update.Priority) {
		return ErrSupportTicketInvalid
	}
	if update.Status != nil && !validSupportTicketStatus(*update.Status) {
		return ErrSupportTicketInvalid
	}
	if !admin && (update.Priority != nil || update.AssigneeID != nil || update.Unassign) {
		return ErrSupportTicketInvalid
	}
	if update.AssigneeID != nil {
		var assignee User
		if err := db.Select("id", "role", "status").First(&assignee, *update.AssigneeID).Error; err != nil || assignee.Role < common.RoleAdminUser || assignee.Status != common.UserStatusEnabled {
			return ErrSupportTicketInvalidAssignee
		}
	}

	return db.Transaction(func(tx *gorm.DB) error {
		var ticket SupportTicket
		query := tx.Where("id = ?", ticketID)
		if !admin {
			query = query.Where("user_id = ?", viewerID)
		}
		if err := lockForUpdate(query).First(&ticket).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrSupportTicketNotFound
			}
			return err
		}
		if update.Status != nil && !validSupportTicketTransition(ticket.Status, *update.Status, admin) {
			return ErrSupportTicketInvalidStatus
		}
		updates := map[string]any{}
		if update.Status != nil {
			updates["status"] = *update.Status
		}
		if update.Priority != nil {
			updates["priority"] = *update.Priority
		}
		if update.Unassign {
			updates["assignee_id"] = nil
		} else if update.AssigneeID != nil {
			updates["assignee_id"] = *update.AssigneeID
		}
		if len(updates) == 0 {
			return ErrSupportTicketInvalid
		}
		return tx.Model(&ticket).Updates(updates).Error
	})
}

func ListSupportTicketReplyTemplates(db *gorm.DB) ([]SupportTicketReplyTemplate, error) {
	var templates []SupportTicketReplyTemplate
	if err := db.Order("title ASC, id ASC").Find(&templates).Error; err != nil {
		return nil, err
	}
	return templates, nil
}

func SaveSupportTicketReplyTemplate(db *gorm.DB, template *SupportTicketReplyTemplate) error {
	template.Title = strings.TrimSpace(template.Title)
	template.Body = strings.TrimSpace(template.Body)
	if !validSupportTicketTemplate(template.Title, template.Body) {
		return ErrSupportTicketInvalid
	}
	if template.ID == 0 {
		if err := db.Create(template).Error; err != nil {
			if isDuplicateKeyError(err) {
				return ErrSupportTicketTemplateDuplicate
			}
			return err
		}
		return nil
	}
	result := db.Model(&SupportTicketReplyTemplate{}).Where("id = ?", template.ID).Updates(map[string]any{
		"title": template.Title,
		"body":  template.Body,
	})
	if result.Error != nil {
		if isDuplicateKeyError(result.Error) {
			return ErrSupportTicketTemplateDuplicate
		}
		return result.Error
	}
	if result.RowsAffected == 0 {
		// MySQL counts changed rows rather than matched rows, so saving the
		// unchanged title and body in the same second can report zero rows even
		// though the template exists. Only a missing row is "not found".
		var existing SupportTicketReplyTemplate
		if err := db.Select("id").First(&existing, template.ID).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrSupportTicketTemplateNotFound
			}
			return err
		}
	}
	return db.First(template, template.ID).Error
}

func DeleteSupportTicketReplyTemplate(db *gorm.DB, templateID int64) error {
	result := db.Delete(&SupportTicketReplyTemplate{}, templateID)
	if result.Error != nil {
		return result.Error
	}
	if result.RowsAffected == 0 {
		return ErrSupportTicketTemplateNotFound
	}
	return nil
}

func validSupportTicketSubject(subject string) bool {
	return subject != "" && utf8.RuneCountInString(subject) <= SupportTicketSubjectMaxLength
}

func validSupportTicketBody(body string) bool {
	return body != "" && utf8.RuneCountInString(body) <= SupportTicketMessageMaxLength
}

func validSupportTicketTemplate(title, body string) bool {
	return title != "" && utf8.RuneCountInString(title) <= SupportTicketTemplateMaxTitle &&
		body != "" && utf8.RuneCountInString(body) <= SupportTicketTemplateMaxBody
}

func validSupportTicketCategory(category string) bool {
	switch category {
	case SupportTicketCategoryAccount, SupportTicketCategoryBilling, SupportTicketCategoryAPI,
		SupportTicketCategoryBug, SupportTicketCategoryOther:
		return true
	default:
		return false
	}
}

func validSupportTicketPriority(priority string) bool {
	switch priority {
	case SupportTicketPriorityLow, SupportTicketPriorityNormal, SupportTicketPriorityHigh, SupportTicketPriorityUrgent:
		return true
	default:
		return false
	}
}

func validSupportTicketStatus(status string) bool {
	switch status {
	case SupportTicketStatusOpen, SupportTicketStatusWaiting, SupportTicketStatusResolved, SupportTicketStatusClosed:
		return true
	default:
		return false
	}
}

func validSupportTicketTransition(current, next string, admin bool) bool {
	if current == next {
		return true
	}
	if admin {
		return validSupportTicketStatus(next)
	}
	return (next == SupportTicketStatusClosed && current != SupportTicketStatusClosed) ||
		(next == SupportTicketStatusOpen && current == SupportTicketStatusClosed)
}
