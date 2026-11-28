package controller

import (
	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/logger"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
)

// paySubscriptionBillCreem creates a Creem checkout for a pending subscription
// bill. Creem returns the buyer to the product's configured success URL.
func paySubscriptionBillCreem(c *gin.Context, order *model.SubscriptionOrder, plan *model.SubscriptionPlan) (*BillPaymentInstruction, error) {
	if plan.CreemProductId == "" {
		return nil, common.NewMessage("CreemProductId is not configured for this plan")
	}
	if setting.CreemWebhookSecret == "" && !setting.CreemTestMode {
		return nil, common.NewMessage("Creem webhook is not configured")
	}

	user, err := model.GetUserById(order.UserId, false)
	if err != nil {
		return nil, err
	}
	if user == nil {
		return nil, common.NewMessage("User does not exist")
	}

	currency := "USD"
	switch operation_setting.GetGeneralSetting().QuotaDisplayType {
	case operation_setting.QuotaDisplayTypeCNY:
		currency = "CNY"
	case operation_setting.QuotaDisplayTypeUSD:
		currency = "USD"
	default:
		currency = "USD"
	}
	product := &CreemProduct{
		ProductId: plan.CreemProductId,
		Name:      plan.Title,
		Price:     order.Money,
		Currency:  currency,
		Quota:     0,
	}

	checkoutUrl, err := genCreemLink(c.Request.Context(), order.TradeNo, product, user.Email, user.Username)
	if err != nil {
		logger.LogError(c.Request.Context(), common.LogText("Creem failed to create subscription payment link trade_no=%s product_id=%s error=%q", order.TradeNo, product.ProductId, err.Error()))
		return nil, common.NewMessage("Failed to start payment")
	}
	if err := model.BeginSubscriptionBillPayment(order.TradeNo, model.PaymentProviderCreem, model.PaymentMethodCreem); err != nil {
		return nil, err
	}

	return &BillPaymentInstruction{
		Kind:   BillInstructionRedirect,
		URL:    checkoutUrl,
		NewTab: true,
	}, nil
}
