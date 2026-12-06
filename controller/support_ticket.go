package controller

import (
	"errors"
	"net/http"
	"strconv"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

type supportTicketCreateRequest struct {
	Subject  string `json:"subject"`
	Category string `json:"category"`
	Priority string `json:"priority"`
	Body     string `json:"body"`
}

type supportTicketReplyRequest struct {
	Body string `json:"body"`
}

type supportTicketStatusRequest struct {
	Status string `json:"status"`
}

type supportTicketAdminUpdateRequest struct {
	Status     *string `json:"status"`
	Priority   *string `json:"priority"`
	AssigneeID *int    `json:"assignee_id"`
}

type supportTicketTemplateRequest struct {
	Title string `json:"title"`
	Body  string `json:"body"`
}

type supportTicketAssignee struct {
	ID       int    `json:"id"`
	Username string `json:"username"`
}

func ListUserSupportTickets(c *gin.Context) {
	listSupportTickets(c, false)
}

func ListAdminSupportTickets(c *gin.Context) {
	listSupportTickets(c, true)
}

func listSupportTickets(c *gin.Context, admin bool) {
	page := common.GetPageQuery(c)
	query, valid := supportTicketListQuery(c, admin)
	if !valid {
		common.ApiErrorT(c, "Invalid ticket filters")
		return
	}
	query.Page = page.Page
	query.PageSize = page.PageSize
	items, total, err := model.ListSupportTickets(model.DB, query)
	if err != nil {
		writeSupportTicketError(c, err)
		return
	}
	page.SetItems(items)
	page.SetTotal(int(total))
	common.ApiSuccess(c, page)
}

func supportTicketListQuery(c *gin.Context, admin bool) (model.SupportTicketListQuery, bool) {
	query := model.SupportTicketListQuery{
		ViewerID: c.GetInt("id"),
		Admin:    admin,
		Keyword:  strings.TrimSpace(c.Query("keyword")),
		Status:   c.Query("status"),
		Category: c.Query("category"),
		Priority: c.Query("priority"),
	}
	if !validSupportTicketFilters(query.Status, query.Category, query.Priority) {
		return query, false
	}
	if assignee := c.Query("assignee_id"); assignee != "" {
		if !admin {
			return query, false
		}
		if assignee == "unassigned" {
			query.Unassigned = true
		} else {
			id, err := strconv.Atoi(assignee)
			if err != nil || id <= 0 {
				return query, false
			}
			query.AssigneeID = &id
		}
	}
	return query, true
}

func validSupportTicketFilters(status, category, priority string) bool {
	if status != "" && status != model.SupportTicketStatusOpen && status != model.SupportTicketStatusWaiting && status != model.SupportTicketStatusResolved && status != model.SupportTicketStatusClosed {
		return false
	}
	if category != "" && category != model.SupportTicketCategoryAccount && category != model.SupportTicketCategoryBilling && category != model.SupportTicketCategoryAPI && category != model.SupportTicketCategoryBug && category != model.SupportTicketCategoryOther {
		return false
	}
	return priority == "" || priority == model.SupportTicketPriorityLow || priority == model.SupportTicketPriorityNormal || priority == model.SupportTicketPriorityHigh || priority == model.SupportTicketPriorityUrgent
}

func CreateUserSupportTicket(c *gin.Context) {
	var request supportTicketCreateRequest
	if err := c.ShouldBindJSON(&request); err != nil {
		common.ApiErrorT(c, "Invalid ticket parameters")
		return
	}
	if request.Priority == "" {
		request.Priority = model.SupportTicketPriorityNormal
	}
	ticket, err := model.CreateSupportTicket(model.DB, c.GetInt("id"), c.GetInt("role"), model.CreateSupportTicketRequest{
		Subject: request.Subject, Category: request.Category, Priority: request.Priority, Body: request.Body,
	})
	if err != nil {
		writeSupportTicketError(c, err)
		return
	}
	common.ApiSuccess(c, ticket)
}

func GetUserSupportTicket(c *gin.Context) {
	getSupportTicket(c, false)
}

func GetAdminSupportTicket(c *gin.Context) {
	getSupportTicket(c, true)
}

func getSupportTicket(c *gin.Context, admin bool) {
	ticketID, ok := supportTicketID(c)
	if !ok {
		common.ApiErrorT(c, "Ticket not found")
		return
	}
	viewerID := c.GetInt("id")
	detail, err := model.GetSupportTicket(model.DB, ticketID, viewerID, admin)
	if err != nil {
		writeSupportTicketError(c, err)
		return
	}
	if err := model.MarkSupportTicketRead(model.DB, ticketID, viewerID, admin); err != nil {
		writeSupportTicketError(c, err)
		return
	}
	common.ApiSuccess(c, detail)
}

func ReplyToUserSupportTicket(c *gin.Context) {
	addSupportTicketReply(c, false)
}

func ReplyToAdminSupportTicket(c *gin.Context) {
	addSupportTicketReply(c, true)
}

func addSupportTicketReply(c *gin.Context, admin bool) {
	ticketID, ok := supportTicketID(c)
	if !ok {
		common.ApiErrorT(c, "Ticket not found")
		return
	}
	var request supportTicketReplyRequest
	if err := c.ShouldBindJSON(&request); err != nil {
		common.ApiErrorT(c, "Invalid ticket parameters")
		return
	}
	role := c.GetInt("role")
	if err := model.AddSupportTicketMessage(model.DB, ticketID, c.GetInt("id"), role, admin, model.SupportTicketVisibilityPublic, request.Body); err != nil {
		writeSupportTicketError(c, err)
		return
	}
	common.ApiSuccess(c, gin.H{"ticket_id": ticketID})
}

func AddAdminSupportTicketNote(c *gin.Context) {
	ticketID, ok := supportTicketID(c)
	if !ok {
		common.ApiErrorT(c, "Ticket not found")
		return
	}
	var request supportTicketReplyRequest
	if err := c.ShouldBindJSON(&request); err != nil {
		common.ApiErrorT(c, "Invalid ticket parameters")
		return
	}
	if err := model.AddSupportTicketMessage(model.DB, ticketID, c.GetInt("id"), c.GetInt("role"), true, model.SupportTicketVisibilityNote, request.Body); err != nil {
		writeSupportTicketError(c, err)
		return
	}
	common.ApiSuccess(c, gin.H{"ticket_id": ticketID})
}

func UpdateUserSupportTicketStatus(c *gin.Context) {
	ticketID, ok := supportTicketID(c)
	if !ok {
		common.ApiErrorT(c, "Ticket not found")
		return
	}
	var request supportTicketStatusRequest
	if err := c.ShouldBindJSON(&request); err != nil {
		common.ApiErrorT(c, "Invalid ticket parameters")
		return
	}
	if err := model.UpdateSupportTicket(model.DB, ticketID, model.SupportTicketUpdate{Status: &request.Status}, false, c.GetInt("id")); err != nil {
		writeSupportTicketError(c, err)
		return
	}
	common.ApiSuccess(c, gin.H{"ticket_id": ticketID, "status": request.Status})
}

func UpdateAdminSupportTicket(c *gin.Context) {
	ticketID, ok := supportTicketID(c)
	if !ok {
		common.ApiErrorT(c, "Ticket not found")
		return
	}
	var request supportTicketAdminUpdateRequest
	if err := c.ShouldBindJSON(&request); err != nil {
		common.ApiErrorT(c, "Invalid ticket parameters")
		return
	}
	update := model.SupportTicketUpdate{Status: request.Status, Priority: request.Priority, AssigneeID: request.AssigneeID}
	if request.AssigneeID != nil && *request.AssigneeID == 0 {
		update.AssigneeID = nil
		update.Unassign = true
	}
	if err := model.UpdateSupportTicket(model.DB, ticketID, update, true, c.GetInt("id")); err != nil {
		writeSupportTicketError(c, err)
		return
	}
	common.ApiSuccess(c, gin.H{"ticket_id": ticketID})
}

func MarkUserSupportTicketRead(c *gin.Context) {
	markSupportTicketRead(c, false)
}

func MarkAdminSupportTicketRead(c *gin.Context) {
	markSupportTicketRead(c, true)
}

func markSupportTicketRead(c *gin.Context, admin bool) {
	ticketID, ok := supportTicketID(c)
	if !ok {
		common.ApiErrorT(c, "Ticket not found")
		return
	}
	if err := model.MarkSupportTicketRead(model.DB, ticketID, c.GetInt("id"), admin); err != nil {
		writeSupportTicketError(c, err)
		return
	}
	common.ApiSuccess(c, gin.H{"ticket_id": ticketID})
}

func ListSupportTicketAssignees(c *gin.Context) {
	var users []supportTicketAssignee
	err := model.DB.Model(&model.User{}).
		Select("id, username").
		Where("role >= ? AND status = ?", common.RoleAdminUser, common.UserStatusEnabled).
		Order("username ASC").
		Find(&users).Error
	if err != nil {
		writeSupportTicketError(c, err)
		return
	}
	common.ApiSuccess(c, users)
}

func ListAdminSupportTicketReplyTemplates(c *gin.Context) {
	templates, err := model.ListSupportTicketReplyTemplates(model.DB)
	if err != nil {
		writeSupportTicketError(c, err)
		return
	}
	common.ApiSuccess(c, templates)
}

func CreateAdminSupportTicketReplyTemplate(c *gin.Context) {
	saveSupportTicketReplyTemplate(c, 0)
}

func UpdateAdminSupportTicketReplyTemplate(c *gin.Context) {
	templateID, ok := supportTicketID(c)
	if !ok {
		common.ApiErrorT(c, "Reply template not found")
		return
	}
	saveSupportTicketReplyTemplate(c, templateID)
}

func saveSupportTicketReplyTemplate(c *gin.Context, templateID int64) {
	var request supportTicketTemplateRequest
	if err := c.ShouldBindJSON(&request); err != nil {
		common.ApiErrorT(c, "Invalid reply template")
		return
	}
	template := &model.SupportTicketReplyTemplate{
		ID: templateID, Title: request.Title, Body: request.Body, CreatedBy: c.GetInt("id"),
	}
	if err := model.SaveSupportTicketReplyTemplate(model.DB, template); err != nil {
		writeSupportTicketError(c, err)
		return
	}
	common.ApiSuccess(c, template)
}

func DeleteAdminSupportTicketReplyTemplate(c *gin.Context) {
	templateID, ok := supportTicketID(c)
	if !ok {
		common.ApiErrorT(c, "Reply template not found")
		return
	}
	if err := model.DeleteSupportTicketReplyTemplate(model.DB, templateID); err != nil {
		writeSupportTicketError(c, err)
		return
	}
	common.ApiSuccess(c, gin.H{"id": templateID})
}

func supportTicketID(c *gin.Context) (int64, bool) {
	id, err := strconv.ParseInt(c.Param("id"), 10, 64)
	return id, err == nil && id > 0
}

func writeSupportTicketError(c *gin.Context, err error) {
	switch {
	case errors.Is(err, model.ErrSupportTicketNotFound), errors.Is(err, gorm.ErrRecordNotFound):
		common.ApiErrorT(c, "Ticket not found")
	case errors.Is(err, model.ErrSupportTicketInvalidStatus):
		common.ApiErrorT(c, "This ticket status update is not allowed")
	case errors.Is(err, model.ErrSupportTicketInvalidAssignee):
		common.ApiErrorT(c, "The assignee must be an active administrator")
	case errors.Is(err, model.ErrSupportTicketTemplateNotFound):
		common.ApiErrorT(c, "Reply template not found")
	case errors.Is(err, model.ErrSupportTicketTemplateDuplicate):
		common.ApiErrorT(c, "Invalid reply template")
	case errors.Is(err, model.ErrSupportTicketInvalid):
		common.ApiErrorT(c, "Invalid ticket parameters")
	default:
		common.ApiErrorStatus(c, http.StatusInternalServerError, common.NewMessage("Unable to process the ticket request"))
	}
}
