package controller

import (
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/logger"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/setting"
	"github.com/gin-gonic/gin"
	"github.com/shopspring/decimal"
)

// paySubscriptionBillWaffoPancake creates a Waffo Pancake checkout session for
// a pending subscription bill. The webhook dispatcher finds the bill through
// OrderMerchantExternalID, so no trade-number prefix is required.
func paySubscriptionBillWaffoPancake(c *gin.Context, order *model.SubscriptionOrder, plan *model.SubscriptionPlan) (*BillPaymentInstruction, error) {
	if strings.TrimSpace(plan.WaffoPancakeProductId) == "" {
		return nil, common.NewMessage("WaffoPancakeProductId is not configured for this plan")
	}
	// Plan targets its own Pancake product, so we only require credentials
	// here — not the gateway-level WaffoPancakeProductID.
	if strings.TrimSpace(setting.WaffoPancakeMerchantID) == "" ||
		strings.TrimSpace(setting.WaffoPancakePrivateKey) == "" {
		return nil, common.NewMessage("Waffo Pancake is not configured or key is invalid")
	}

	user, err := model.GetUserById(order.UserId, false)
	if err != nil {
		return nil, err
	}
	if user == nil {
		return nil, common.NewMessage("User does not exist")
	}

	expiresInSeconds := 45 * 60
	session, err := service.CreateWaffoPancakeCheckoutSession(c.Request.Context(), &service.WaffoPancakeCreateSessionParams{
		ProductID:     plan.WaffoPancakeProductId,
		BuyerIdentity: service.WaffoPancakeBuyerIdentityFromUserID(user.Id),
		PriceSnapshot: &service.WaffoPancakePriceSnapshot{
			Amount:      decimal.NewFromFloat(order.Money).StringFixed(2),
			TaxCategory: "saas",
		},
		BuyerEmail:              getWaffoPancakeBuyerEmail(user),
		ExpiresInSeconds:        &expiresInSeconds,
		OrderMerchantExternalID: order.TradeNo,
	})
	if err != nil {
		logger.LogError(c.Request.Context(), common.LogText("Waffo Pancake failed to create subscription checkout session user_id=%d plan_id=%d trade_no=%s error=%q", user.Id, plan.Id, order.TradeNo, err.Error()))
		return nil, common.NewMessage("Failed to start payment")
	}
	if err := model.BeginSubscriptionBillPayment(order.TradeNo, model.PaymentProviderWaffoPancake, model.PaymentMethodWaffoPancake); err != nil {
		return nil, err
	}
	logger.LogInfo(c.Request.Context(), common.LogText("Waffo Pancake subscription order created user_id=%d plan_id=%d trade_no=%s session_id=%s money=%.2f", user.Id, plan.Id, order.TradeNo, session.SessionID, order.Money))

	return &BillPaymentInstruction{
		Kind:   BillInstructionRedirect,
		URL:    session.CheckoutURL,
		NewTab: false,
	}, nil
}
