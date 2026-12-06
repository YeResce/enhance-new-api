package controller

import (
	"errors"
	"net/http"
	"strconv"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/setting/operation_setting"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

// GetIdentityVerificationStatus returns the current user's masked verification
// state plus the administrator policy that requires it.
func GetIdentityVerificationStatus(c *gin.Context) {
	userId := c.GetInt("id")
	setting := operation_setting.GetIdentityVerificationSetting()
	data := gin.H{
		"enabled":            setting.Enabled,
		"verified":           false,
		"types":              service.IdentityVerificationTypes(),
		"restricted_actions": service.IdentityVerificationRestrictedActions(),
		"provider":           service.IdentityVerificationProviderName(),
	}
	if middleware.AccountAccess(c).RequireIdentityID != 0 {
		data["types"] = []string{}
		if setting.Enabled && setting.PersonalEnabled {
			data["types"] = []string{operation_setting.IdentityVerificationTypePersonal}
		}
		common.ApiSuccess(c, data)
		return
	}
	if setting.Enabled && setting.EnterpriseEnabled && setting.EnterpriseRequiresLegalRepresentative() {
		data["enterprise_requires_legal_representative"] = true
	}
	if !setting.Enabled {
		common.ApiSuccess(c, data)
		return
	}
	record, err := model.GetIdentityVerification(userId)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	if record != nil {
		data["verified"] = record.Status == model.IdentityStatusVerified
		data["verification_type"] = record.VerificationType
		data["name_masked"] = record.NameMasked
		data["id_number_masked"] = record.IdNumberMasked
		data["enterprise_name_masked"] = record.EnterpriseNameMasked
		data["credit_code_masked"] = record.CreditCodeMasked
		data["verified_at"] = record.VerifiedAt
		if record.LockedUntil > common.GetTimestamp() {
			data["locked_until"] = record.LockedUntil
		}
	}
	common.ApiSuccess(c, data)
}

// SubmitIdentityVerification verifies the authenticated user's name and ID
// number against the configured provider and stores only the masked result.
func SubmitIdentityVerification(c *gin.Context) {
	userId := c.GetInt("id")
	var request service.IdentityVerificationInput
	if err := common.DecodeJson(c.Request.Body, &request); err != nil {
		common.ApiErrorT(c, "Invalid parameters")
		return
	}
	result, err := service.SubmitIdentityVerification(c.Request.Context(), userId, request, middleware.AccountAccess(c).AccountAccessVersion)
	if err != nil {
		recordUserSecurityAudit(c, userId, "user.identity_verify", map[string]any{
			"success":  false,
			"outcome":  "failed",
			"provider": service.IdentityVerificationProviderName(),
			"reason":   identityVerificationAuditReason(err),
		})
		writeIdentityVerificationError(c, err)
		return
	}
	recordUserSecurityAudit(c, userId, "user.identity_verify", map[string]any{
		"success":  true,
		"outcome":  "succeeded",
		"provider": result.Provider,
		"type":     result.Type,
	})
	if result.ReauthenticationRequired {
		// Only clear the completing session's cookie. Another tab can have
		// already signed in with a different session.
		if identity, ok := middleware.GetSessionAuthIdentity(c); ok {
			if refresh, err := c.Cookie(service.RefreshCookieName); err == nil {
				if sid, ok := service.RefreshTokenSID(refresh); ok && sid == identity.SessionID {
					service.ClearRefreshCookie(c)
				}
			}
		}
	}
	common.ApiSuccess(c, gin.H{
		"verified":                  true,
		"verification_type":         result.Type,
		"name_masked":               result.NameMasked,
		"id_number_masked":          result.IdNumberMasked,
		"enterprise_name_masked":    result.EnterpriseNameMasked,
		"credit_code_masked":        result.CreditCodeMasked,
		"verified_at":               common.GetTimestamp(),
		"reauthentication_required": result.ReauthenticationRequired,
	})
}

func writeIdentityVerificationError(c *gin.Context, err error) {
	if errors.Is(err, model.ErrAccountRestrictionConflict) {
		writeAccountRestrictionError(c, err)
		return
	}
	var retry *service.IdentityRetryError
	if errors.As(err, &retry) {
		code := "IDENTITY_VERIFICATION_RATE_LIMITED"
		message := "Too many real-name verification attempts. Try again later."
		if errors.Is(retry.Err, service.ErrIdentityVerificationLocked) {
			code = "IDENTITY_VERIFICATION_LOCKED"
			message = "Real-name verification is temporarily locked. Try again later."
		}
		common.ApiErrorStatus(c, http.StatusTooManyRequests, common.NewMessage(message), gin.H{
			"code": code,
			"data": gin.H{"retry_after": retry.RetryAfter},
		})
		return
	}
	switch {
	case errors.Is(err, service.ErrIdentityVerificationDisabled):
		common.ApiErrorT(c, "Real-name verification is not enabled")
	case errors.Is(err, service.ErrIdentityTypeUnavailable):
		common.ApiErrorT(c, "This verification type is not enabled")
	case errors.Is(err, service.ErrIdentityInputInvalid):
		common.ApiErrorT(c, "Enter a valid real name and 18-digit ID number")
	case errors.Is(err, service.ErrIdentityAlreadyVerified):
		common.ApiErrorT(c, "This account is already verified")
	case errors.Is(err, service.ErrIdentityProviderUnavailable):
		common.ApiErrorT(c, "The real-name verification service is temporarily unavailable. Try again later.")
	default:
		common.ApiErrorT(c, "Real-name verification failed. Check your information and try again.")
	}
}

func identityVerificationAuditReason(err error) string {
	switch {
	case errors.Is(err, service.ErrIdentityVerificationDisabled):
		return "disabled"
	case errors.Is(err, service.ErrIdentityInputInvalid):
		return "input_invalid"
	case errors.Is(err, service.ErrIdentityTypeUnavailable):
		return "type_unavailable"
	case errors.Is(err, service.ErrIdentityAlreadyVerified):
		return "already_verified"
	case errors.Is(err, service.ErrIdentityDuplicate):
		return "duplicate"
	case errors.Is(err, service.ErrIdentityProviderRejected):
		return "provider_rejected"
	case errors.Is(err, service.ErrIdentityProviderUnavailable):
		return "provider_unavailable"
	case errors.Is(err, service.ErrIdentityVerificationLocked):
		return "locked"
	case errors.Is(err, service.ErrIdentityVerificationRateLimited):
		return "rate_limited"
	default:
		return "internal"
	}
}

// writeRegisterIdentityVerificationError answers a registration-time
// verification failure. Duplicate identities intentionally share the generic
// failure text so registration cannot be used to enumerate accounts.
func writeRegisterIdentityVerificationError(c *gin.Context, err error) {
	switch {
	case errors.Is(err, service.ErrIdentityInputInvalid):
		common.ApiErrorT(c, "Enter a valid real name and 18-digit ID number")
	case errors.Is(err, service.ErrIdentityProviderUnavailable):
		common.ApiErrorT(c, "The real-name verification service is temporarily unavailable. Try again later.")
	default:
		common.ApiErrorT(c, "Real-name verification failed. Check your information and try again.")
	}
}

// identityVerificationAllowsDefaultToken suppresses the automatic token of a
// new account that is not verified while key creation is restricted.
func identityVerificationAllowsDefaultToken(result *service.IdentityVerificationResult) bool {
	if result != nil {
		return true
	}
	return !operation_setting.GetIdentityVerificationSetting().ActionRestricted(operation_setting.IdentityActionTokenCreate)
}

// ResetUserIdentityVerification clears an administrator-managed user's
// verification so the identity can be verified again.
func ResetUserIdentityVerification(c *gin.Context) {
	id, err := strconv.Atoi(c.Param("id"))
	if err != nil {
		common.ApiErrorT(c, "Invalid parameters")
		return
	}
	target, err := model.GetUserById(id, false)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	if !canManageTargetRole(c.GetInt("role"), target.Role) {
		common.ApiErrorT(c, "No permission to access users of same or higher level")
		return
	}
	record, err := model.GetIdentityVerification(id)
	if err != nil {
		writeAccountRestrictionError(c, err)
		return
	}
	enterprise := record != nil && record.CreditCodeHash != nil
	if !enterprise {
		if err := service.CheckPersonalIdentityRequirement(); err != nil {
			common.ApiError(c, err)
			return
		}
	}
	proof := requireAdminUserProof(c, service.VerificationScopeAdminAccountRestriction, service.AdminAccountRestrictionContext{
		UserID: id, Action: "reset_identity",
	})
	if proof == nil {
		return
	}
	audit := map[string]any{"username": target.Username, "id": id, "verification_method": proof.Method}
	if enterprise {
		err = model.ResetEnterpriseIdentity(id, c.GetInt("role"))
	} else {
		var result model.IdentityVerificationRequest
		result, err = model.RequirePersonalIdentity(c.GetInt("id"), c.GetInt("role"), id, uuid.NewString())
		audit["request_id"] = result.ID
	}
	if err != nil {
		writeAccountRestrictionError(c, err)
		return
	}
	if err := model.PublishUserAuthCache(id); err != nil {
		_ = model.InvalidateUserCache(id)
	}
	recordManageAuditFor(c, id, "user.identity_verification_reset", audit)
	common.ApiSuccessT(c, "Real-name verification for this user has been reset", nil)
}

// TestIdentityVerificationProvider calls the saved provider configuration with
// administrator-supplied sample data. Nothing is persisted.
func TestIdentityVerificationProvider(c *gin.Context) {
	var request service.IdentityVerificationInput
	if err := common.DecodeJson(c.Request.Body, &request); err != nil {
		common.ApiErrorT(c, "Invalid parameters")
		return
	}
	outcome, err := service.TestIdentityProvider(c.Request.Context(), request)
	if err != nil {
		switch {
		case errors.Is(err, service.ErrIdentityInputInvalid):
			common.ApiErrorT(c, "Enter valid verification information")
		case errors.Is(err, service.ErrIdentityTypeUnavailable):
			common.ApiErrorT(c, "This verification type is not configured")
		case errors.Is(err, service.ErrIdentityVerificationDisabled):
			common.ApiErrorT(c, "Enter the identity verification endpoint before testing")
		case errors.Is(err, service.ErrIdentityProviderRejected):
			common.ApiErrorT(c, "The provider rejected the verification. Check the response success path and accepted values.")
		default:
			common.ApiErrorT(c, "The provider response could not be read. Check the endpoint, request template, and response path.")
		}
		return
	}
	recordManageAudit(c, "option.identity_verification_test", map[string]any{
		"matched":     outcome.Matched,
		"http_status": outcome.HTTPStatus,
	})
	common.ApiSuccess(c, gin.H{
		"matched":          outcome.Matched,
		"http_status":      outcome.HTTPStatus,
		"provider_message": outcome.ProviderMessage,
		"request_id":       outcome.RequestId,
	})
}
