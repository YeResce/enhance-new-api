package router

import (
	"net/http"

	"github.com/gin-gonic/gin"

	"github.com/QuantumNous/new-api/controller"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/service/authz"
)

func registerTicketRoutes(apiRouter *gin.RouterGroup) {
	userTickets := apiRouter.Group("/tickets", middleware.DisableCache(), middleware.UserAuth())
	userTickets.GET("", controller.ListUserSupportTickets)
	userTickets.POST("", middleware.UserCriticalRateLimit("support-ticket-create"), controller.CreateUserSupportTicket)
	userTickets.GET("/:id", controller.GetUserSupportTicket)
	userTickets.POST("/:id/replies", middleware.UserCriticalRateLimit("support-ticket-reply"), controller.ReplyToUserSupportTicket)
	userTickets.PATCH("/:id/status", controller.UpdateUserSupportTicketStatus)
	userTickets.POST("/:id/read", controller.MarkUserSupportTicketRead)

	adminTickets := apiRouter.Group("/admin/tickets", middleware.AdminAuth(), middleware.DisableCache())
	handlePermissionRoute(adminTickets, http.MethodGet, "/", authz.SupportTicketRead, controller.ListAdminSupportTickets)
	handlePermissionRoute(adminTickets, http.MethodGet, "/assignees", authz.SupportTicketRead, controller.ListSupportTicketAssignees)
	handlePermissionRoute(adminTickets, http.MethodGet, "/reply-templates", authz.SupportTicketRead, controller.ListAdminSupportTicketReplyTemplates)
	handlePermissionRoute(adminTickets, http.MethodPost, "/reply-templates", authz.SupportTicketWrite, controller.CreateAdminSupportTicketReplyTemplate)
	handlePermissionRoute(adminTickets, http.MethodPut, "/reply-templates/:id", authz.SupportTicketWrite, controller.UpdateAdminSupportTicketReplyTemplate)
	handlePermissionRoute(adminTickets, http.MethodDelete, "/reply-templates/:id", authz.SupportTicketWrite, controller.DeleteAdminSupportTicketReplyTemplate)
	handlePermissionRoute(adminTickets, http.MethodGet, "/:id", authz.SupportTicketRead, controller.GetAdminSupportTicket)
	handlePermissionRoute(adminTickets, http.MethodPost, "/:id/replies", authz.SupportTicketOperate, controller.ReplyToAdminSupportTicket)
	handlePermissionRoute(adminTickets, http.MethodPost, "/:id/internal-notes", authz.SupportTicketOperate, controller.AddAdminSupportTicketNote)
	adminTickets.POST("/:id/appeal-decision", middleware.RequirePermission(authz.SupportTicketOperate), middleware.CriticalRateLimit(), middleware.AnonymousRequestBodyLimit(), controller.DecideAccountAppeal)
	handlePermissionRoute(adminTickets, http.MethodPatch, "/:id", authz.SupportTicketOperate, controller.UpdateAdminSupportTicket)
	handlePermissionRoute(adminTickets, http.MethodPost, "/:id/read", authz.SupportTicketRead, controller.MarkAdminSupportTicketRead)
}
