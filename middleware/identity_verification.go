package middleware

import (
	"net/http"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service"

	"github.com/gin-gonic/gin"
)

// RequireIdentityVerification blocks a dashboard action for a user who has not
// completed real-name verification while that action is configured as
// restricted. It must run after UserAuth.
func RequireIdentityVerification(action string) gin.HandlerFunc {
	return func(c *gin.Context) {
		userCache, err := model.GetUserCache(c.GetInt("id"))
		if err != nil {
			common.ApiErrorStatus(c, http.StatusInternalServerError, common.NewMessage("Database error, please contact the administrator"))
			c.Abort()
			return
		}
		if !service.IdentityVerificationRequired(userCache, action) {
			c.Next()
			return
		}
		common.ApiErrorStatus(c, http.StatusForbidden, common.NewMessage("Real-name verification is required for this action. Complete it in Security & Access."), gin.H{
			"code": "IDENTITY_VERIFICATION_REQUIRED",
			"data": gin.H{"action": action},
		})
		c.Abort()
	}
}
