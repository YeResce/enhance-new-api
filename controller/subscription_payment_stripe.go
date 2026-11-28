package controller

import (
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/logger"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting"
	"github.com/gin-gonic/gin"
	"github.com/stripe/stripe-go/v81"
	"github.com/stripe/stripe-go/v81/checkout/session"
)

// paySubscriptionBillStripe creates a Stripe Checkout link for a pending
// subscription bill. Success/cancel return to the bill detail page.
func paySubscriptionBillStripe(c *gin.Context, order *model.SubscriptionOrder, plan *model.SubscriptionPlan) (*BillPaymentInstruction, error) {
	if plan.StripePriceId == "" {
		return nil, common.NewMessage("StripePriceId is not configured for this plan")
	}
	if !strings.HasPrefix(setting.StripeApiSecret, "sk_") && !strings.HasPrefix(setting.StripeApiSecret, "rk_") {
		return nil, common.NewMessage("Stripe is not configured or key is invalid")
	}
	if setting.StripeWebhookSecret == "" {
		return nil, common.NewMessage("Stripe webhook is not configured")
	}

	user, err := model.GetUserById(order.UserId, false)
	if err != nil {
		return nil, err
	}
	if user == nil {
		return nil, common.NewMessage("User does not exist")
	}

	payLink, err := genStripeSubscriptionLink(order.TradeNo, user.StripeCustomer, user.Email, plan.StripePriceId)
	if err != nil {
		logger.LogError(c.Request.Context(), common.LogText("Stripe failed to create subscription payment link trade_no=%s plan_id=%d error=%q", order.TradeNo, plan.Id, err.Error()))
		return nil, common.NewMessage("Failed to start payment")
	}
	if err := model.BeginSubscriptionBillPayment(order.TradeNo, model.PaymentProviderStripe, model.PaymentMethodStripe); err != nil {
		return nil, err
	}

	return &BillPaymentInstruction{
		Kind:   BillInstructionRedirect,
		URL:    payLink,
		NewTab: true,
	}, nil
}

func genStripeSubscriptionLink(referenceId string, customerId string, email string, priceId string) (string, error) {
	stripe.Key = setting.StripeApiSecret

	returnPath := paymentReturnPath(billPagePath(referenceId))
	params := &stripe.CheckoutSessionParams{
		ClientReferenceID: stripe.String(referenceId),
		SuccessURL:        stripe.String(returnPath + "?pay=success"),
		CancelURL:         stripe.String(returnPath + "?pay=cancel"),
		LineItems: []*stripe.CheckoutSessionLineItemParams{
			{
				Price:    stripe.String(priceId),
				Quantity: stripe.Int64(1),
			},
		},
		Mode: stripe.String(string(stripe.CheckoutSessionModeSubscription)),
	}

	if "" == customerId {
		if "" != email {
			params.CustomerEmail = stripe.String(email)
		}
		params.CustomerCreation = stripe.String(string(stripe.CheckoutSessionCustomerCreationAlways))
	} else {
		params.Customer = stripe.String(customerId)
	}

	result, err := session.New(params)
	if err != nil {
		return "", err
	}
	return result.URL, nil
}
