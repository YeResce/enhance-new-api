package controller

import (
	"errors"
	"net/http"
	"strconv"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
)

type accountRestriction struct {
	Type      string `json:"type"`
	RequestID int64  `json:"request_id"`
	Reason    string `json:"reason,omitempty"`
	TicketID  *int64 `json:"ticket_id,omitempty"`
}

func GetAccountRestrictions(c *gin.Context) {
	if _, ok := requireBrowserSession(c); !ok {
		return
	}
	access := middleware.AccountAccess(c)
	restrictions := make([]accountRestriction, 0, 2)
	if access.RequireIdentityID != 0 {
		restrictions = append(restrictions, accountRestriction{Type: "identity", RequestID: access.RequireIdentityID})
	}
	if access.ActiveBanID != 0 {
		ban, err := model.GetAccountBan(access.Id, access.ActiveBanID)
		if err != nil {
			writeAccountRestrictionError(c, err)
			return
		}
		restrictions = append(restrictions, accountRestriction{Type: "ban", RequestID: ban.ID, Reason: ban.Reason, TicketID: ban.TicketID})
	}
	common.ApiSuccess(c, restrictions)
}

func PreviewPersonalIdentityRequirement(c *gin.Context) {
	count, err := model.CountIdentityVerificationTargets()
	if err != nil {
		writeAccountRestrictionError(c, err)
		return
	}
	common.ApiSuccess(c, gin.H{"affected": count})
}

func RequirePersonalIdentity(c *gin.Context) {
	targetID := 0
	if c.Param("id") != "" {
		id, err := strconv.Atoi(c.Param("id"))
		if err != nil || id <= 0 {
			common.ApiErrorT(c, "Invalid parameters")
			return
		}
		targetID = id
	}
	var request struct {
		Submission string `json:"submission"`
	}
	if err := common.DecodeJson(c.Request.Body, &request); err != nil {
		common.ApiErrorT(c, "Invalid parameters")
		return
	}
	submission, err := uuid.Parse(request.Submission)
	if err != nil || submission == uuid.Nil || submission.String() != request.Submission {
		common.ApiErrorT(c, "Invalid parameters")
		return
	}
	if _, ok := requireBrowserSession(c); !ok {
		return
	}
	if targetID != 0 {
		target, err := model.GetUserById(targetID, false)
		if err != nil {
			writeAccountRestrictionError(c, err)
			return
		}
		if !canManageTargetRole(c.GetInt("role"), target.Role) {
			common.ApiErrorT(c, "No permission to access users of same or higher level")
			return
		}
	}
	existing, err := model.FindIdentityRequirement(c.GetInt("id"), targetID, request.Submission)
	if err == nil {
		common.ApiSuccess(c, existing)
		return
	}
	if !errors.Is(err, gorm.ErrRecordNotFound) {
		writeAccountRestrictionError(c, err)
		return
	}
	if err := service.CheckPersonalIdentityRequirement(); err != nil {
		common.ApiError(c, err)
		return
	}
	proof := requireAdminUserProof(c, service.VerificationScopeAdminAccountRestriction, service.AdminAccountRestrictionContext{
		UserID: targetID, Action: "require_identity", Reference: request.Submission,
	})
	if proof == nil {
		return
	}
	result, err := model.RequirePersonalIdentity(c.GetInt("id"), c.GetInt("role"), targetID, request.Submission)
	if err != nil {
		writeAccountRestrictionError(c, err)
		return
	}
	recordManageAuditFor(c, targetID, "user.identity_required", map[string]any{"request_id": result.ID, "affected": result.Affected, "verification_method": proof.Method})
	common.ApiSuccess(c, result)
}

func CancelPersonalIdentityRequirement(c *gin.Context) {
	targetID, err := strconv.Atoi(c.Param("id"))
	var request struct {
		RequestID int64 `json:"request_id"`
	}
	if err != nil || targetID <= 0 || common.DecodeJson(c.Request.Body, &request) != nil || request.RequestID <= 0 {
		common.ApiErrorT(c, "Invalid parameters")
		return
	}
	if _, ok := requireBrowserSession(c); !ok {
		return
	}
	proof := requireAdminUserProof(c, service.VerificationScopeAdminAccountRestriction, service.AdminAccountRestrictionContext{
		UserID: targetID, Action: "cancel_identity", Reference: strconv.FormatInt(request.RequestID, 10),
	})
	if proof == nil {
		return
	}
	if err := model.CancelPersonalIdentityRequirement(targetID, c.GetInt("role"), request.RequestID); err != nil {
		writeAccountRestrictionError(c, err)
		return
	}
	recordManageAuditFor(c, targetID, "user.identity_requirement_cancelled", map[string]any{"request_id": request.RequestID, "verification_method": proof.Method})
	common.ApiSuccess(c, nil)
}

func ChangeAccountBan(c *gin.Context) {
	targetID, err := strconv.Atoi(c.Param("id"))
	if err != nil || targetID <= 0 {
		common.ApiErrorT(c, "Invalid parameters")
		return
	}
	var request struct {
		Reason string `json:"reason"`
		BanID  int64  `json:"ban_id"`
	}
	if err := common.DecodeJson(c.Request.Body, &request); err != nil {
		common.ApiErrorT(c, "Invalid parameters")
		return
	}
	action := "ban"
	reference := ""
	if c.Request.Method == http.MethodDelete {
		action = "unban"
		reference = strconv.FormatInt(request.BanID, 10)
	}
	proof := requireAdminUserProof(c, service.VerificationScopeAdminAccountRestriction, service.AdminAccountRestrictionContext{
		UserID: targetID, Action: action, Reference: reference,
	})
	if proof == nil {
		return
	}
	banID := request.BanID
	if action == "ban" {
		ban, banErr := model.BanAccount(targetID, c.GetInt("role"), request.Reason)
		err = banErr
		banID = ban.ID
	} else {
		err = model.ReleaseAccountBan(targetID, c.GetInt("role"), banID)
	}
	if err != nil {
		writeAccountRestrictionError(c, err)
		return
	}
	_ = model.PublishUserAuthCache(targetID)
	recordManageAuditFor(c, targetID, "user."+action, map[string]any{"ban_id": banID, "verification_method": proof.Method})
	common.ApiSuccess(c, gin.H{"ban_id": banID})
}

func CreateAccountAppeal(c *gin.Context) {
	if _, ok := requireBrowserSession(c); !ok {
		return
	}
	var request struct {
		BanID   int64  `json:"ban_id"`
		Subject string `json:"subject"`
		Body    string `json:"body"`
	}
	if err := common.DecodeJson(c.Request.Body, &request); err != nil {
		common.ApiErrorT(c, "Invalid ticket parameters")
		return
	}
	access := middleware.AccountAccess(c)
	ticketID, err := model.CreateAccountAppeal(access.Id, c.GetInt("role"), request.BanID, access.AccountAccessVersion, request.Subject, request.Body)
	if err != nil {
		writeAccountRestrictionError(c, err)
		return
	}
	common.ApiSuccess(c, gin.H{"ticket_id": ticketID})
}

func GetAccountAppeal(c *gin.Context) {
	if _, ok := requireBrowserSession(c); !ok {
		return
	}
	ticketID, ok := supportTicketID(c)
	if !ok {
		common.ApiErrorT(c, "Ticket not found")
		return
	}
	access := middleware.AccountAccess(c)
	var detail *model.SupportTicketDetail
	err := model.WithCurrentAccountAppeal(access.Id, access.AccountAccessVersion, ticketID, func(tx *gorm.DB, id int64) error {
		var err error
		detail, err = model.GetSupportTicket(tx, id, access.Id, false)
		if err != nil {
			return err
		}
		return model.MarkSupportTicketRead(tx, id, access.Id, false)
	})
	if err != nil {
		writeAccountRestrictionError(c, err)
		return
	}
	common.ApiSuccess(c, detail)
}

func ReplyToAccountAppeal(c *gin.Context) {
	if _, ok := requireBrowserSession(c); !ok {
		return
	}
	ticketID, ok := supportTicketID(c)
	if !ok {
		common.ApiErrorT(c, "Ticket not found")
		return
	}
	var request supportTicketReplyRequest
	if err := common.DecodeJson(c.Request.Body, &request); err != nil {
		common.ApiErrorT(c, "Invalid ticket parameters")
		return
	}
	access := middleware.AccountAccess(c)
	err := model.WithCurrentAccountAppeal(access.Id, access.AccountAccessVersion, ticketID, func(tx *gorm.DB, id int64) error {
		// A generic ticket closure does not end the account appeal.
		if err := tx.Model(&model.SupportTicket{}).Where("id = ? AND status = ?", id, model.SupportTicketStatusClosed).
			Update("status", model.SupportTicketStatusOpen).Error; err != nil {
			return err
		}
		return model.AddSupportTicketMessage(tx, id, access.Id, c.GetInt("role"), false, model.SupportTicketVisibilityPublic, request.Body)
	})
	if err != nil {
		writeAccountRestrictionError(c, err)
		return
	}
	common.ApiSuccess(c, gin.H{"ticket_id": ticketID})
}

func DecideAccountAppeal(c *gin.Context) {
	ticketID, ok := supportTicketID(c)
	if !ok {
		common.ApiErrorT(c, "Ticket not found")
		return
	}
	var request struct {
		Decision string `json:"decision"`
		Note     string `json:"note"`
	}
	if err := common.DecodeJson(c.Request.Body, &request); err != nil || (request.Decision != "approved" && request.Decision != "rejected") {
		common.ApiErrorT(c, "Invalid ticket parameters")
		return
	}
	ban, err := model.GetAppealByTicket(ticketID)
	if err != nil {
		writeAccountRestrictionError(c, err)
		return
	}
	action := "approve_appeal"
	if request.Decision == "rejected" {
		action = "reject_appeal"
	}
	proof := requireAdminUserProof(c, service.VerificationScopeAdminAccountRestriction, service.AdminAccountRestrictionContext{
		UserID: ban.UserID, Action: action, Reference: strconv.FormatInt(ticketID, 10),
	})
	if proof == nil {
		return
	}
	if err := model.DecideAccountAppeal(c.GetInt("id"), c.GetInt("role"), ticketID, request.Decision, request.Note); err != nil {
		writeAccountRestrictionError(c, err)
		return
	}
	recordManageAuditFor(c, ban.UserID, "user.appeal_decision", map[string]any{"ban_id": ban.ID, "ticket_id": ticketID, "decision": request.Decision, "verification_method": proof.Method})
	common.ApiSuccess(c, nil)
}

func writeAccountRestrictionError(c *gin.Context, err error) {
	switch {
	case errors.Is(err, model.ErrAccountRestrictionConflict):
		common.ApiErrorStatus(c, http.StatusConflict, common.NewMessage("The account restriction has changed"))
	case errors.Is(err, gorm.ErrRecordNotFound):
		writeSupportTicketError(c, model.ErrSupportTicketNotFound)
	default:
		writeSupportTicketError(c, err)
	}
}
