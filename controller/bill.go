package controller

import (
	"errors"
	"fmt"
	"net/url"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service"
	"github.com/gin-gonic/gin"
)

// Bill payment instruction kinds. The web console turns a "redirect" into a
// new-tab/same-tab navigation and a "form" into a hidden form POST.
const (
	BillInstructionCompleted = "completed"
	BillInstructionRedirect  = "redirect"
	BillInstructionForm      = "form"
)

// BillPaymentInstruction is the normalized result of initiating a bill payment.
// Reproducing each provider's raw response shape in the console is avoided.
type BillPaymentInstruction struct {
	Kind   string            `json:"kind"`
	URL    string            `json:"url,omitempty"`
	Action string            `json:"action,omitempty"`
	Fields map[string]string `json:"fields,omitempty"`
	NewTab bool              `json:"new_tab,omitempty"`
}

// billPagePath returns the console path of a bill detail page.
func billPagePath(tradeNo string) string {
	return "/bills/" + url.PathEscape(strings.TrimSpace(tradeNo))
}

type CreateBillRequest struct {
	PlanId int `json:"plan_id"`
}

func CreateBill(c *gin.Context) {
	if !requirePaymentCompliance(c) {
		return
	}

	var req CreateBillRequest
	if err := c.ShouldBindJSON(&req); err != nil || req.PlanId <= 0 {
		common.ApiErrorT(c, "Invalid parameters")
		return
	}

	order, err := model.CreateSubscriptionBill(c.GetInt("id"), req.PlanId)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, gin.H{"trade_no": order.TradeNo})
}

func GetBills(c *gin.Context) {
	respondBills(c, false)
}

func GetAdminBills(c *gin.Context) {
	respondBills(c, true)
}

func respondBills(c *gin.Context, all bool) {
	pageInfo := common.GetPageQuery(c)
	items, total, err := model.ListBills(model.BillListQuery{
		UserId:   c.GetInt("id"),
		All:      all,
		Keyword:  strings.TrimSpace(c.Query("keyword")),
		Kind:     c.Query("type"),
		Status:   c.Query("status"),
		PageInfo: pageInfo,
	})
	if err != nil {
		common.ApiError(c, err)
		return
	}
	pageInfo.SetTotal(int(total))
	pageInfo.SetItems(items)
	common.ApiSuccess(c, pageInfo)
}

func GetBillDetail(c *gin.Context) {
	respondBillDetail(c, c.GetInt("id"))
}

func GetAdminBillDetail(c *gin.Context) {
	respondBillDetail(c, 0)
}

func respondBillDetail(c *gin.Context, viewerUserId int) {
	detail, err := model.BillDetailForViewer(viewerUserId, c.Param("trade_no"))
	if err != nil {
		if errors.Is(err, model.ErrBillNotFound) {
			common.ApiError(c, common.NewMessage("Bill not found"))
			return
		}
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, detail)
}

type PayBillRequest struct {
	Method        string `json:"method"`
	PaymentMethod string `json:"payment_method"`
}

// PayBill confirms payment of a pending bill. Subscription bills choose a
// method here; top-up bills start the provider checkout that was chosen when
// the bill was created; team purchase bills are paid from the wallet balance.
func PayBill(c *gin.Context) {
	if !requirePaymentCompliance(c) {
		return
	}

	var req PayBillRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		common.ApiErrorT(c, "Invalid parameters")
		return
	}
	method := strings.TrimSpace(req.Method)
	if method == "" {
		common.ApiErrorT(c, "Invalid parameters")
		return
	}

	userId := c.GetInt("id")
	detail, err := model.BillDetailForViewer(userId, c.Param("trade_no"))
	if err != nil {
		respondBillPayError(c, err)
		return
	}

	switch detail.Kind {
	case model.BillKindWalletTopUp:
		if detail.Status != common.TopUpStatusPending {
			respondBillPayError(c, model.ErrBillNotPayable)
			return
		}
		LockOrder(detail.TradeNo)
		defer UnlockOrder(detail.TradeNo)
		topUp := model.GetTopUpByTradeNo(detail.TradeNo)
		if topUp == nil {
			respondBillPayError(c, model.ErrBillNotFound)
			return
		}
		instruction, payErr := PayTopUpBill(c, topUp)
		if payErr != nil {
			respondBillPayError(c, payErr)
			return
		}
		common.ApiSuccess(c, instruction)
		return
	case model.BillKindTeam:
		if detail.Status != model.TeamOrderStatusPending {
			respondBillPayError(c, model.ErrBillNotPayable)
			return
		}
		LockOrder(detail.TradeNo)
		defer UnlockOrder(detail.TradeNo)
		if payErr := model.PayTeamOrderWithBalance(userId, detail.TradeNo); payErr != nil {
			respondBillPayError(c, payErr)
			return
		}
		if teamOrder, orderErr := model.GetTeamOrderByTradeNo(detail.TradeNo); orderErr == nil && teamOrder != nil {
			teamName := fmt.Sprintf("#%d", teamOrder.TeamId)
			if team, teamErr := model.GetTeamById(teamOrder.TeamId); teamErr == nil && team != nil {
				teamName = team.Name
			}
			service.NotifyTeamPurchase(userId, fmt.Sprintf("%s: $%.2f", teamName, teamOrder.Money))
		}
		common.ApiSuccess(c, &BillPaymentInstruction{Kind: BillInstructionCompleted})
		return
	case model.BillKindSubscription:
		// Handled below with the subscription-specific payment flow.
	default:
		common.ApiErrorT(c, "This bill cannot be paid")
		return
	}

	order, err := model.GetPayableSubscriptionBill(userId, detail.TradeNo)
	if err != nil {
		if errors.Is(err, model.ErrBillNotFound) {
			common.ApiError(c, common.NewMessage("Bill not found"))
			return
		}
		common.ApiError(c, err)
		return
	}

	LockOrder(order.TradeNo)
	defer UnlockOrder(order.TradeNo)

	plan, err := model.GetSubscriptionPlanById(order.PlanId)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	if !plan.Enabled {
		common.ApiErrorT(c, "Subscription plan is not enabled")
		return
	}
	if plan.MaxPurchasePerUser > 0 {
		count, err := model.CountUserSubscriptionsByPlan(userId, plan.Id)
		if err != nil {
			common.ApiError(c, err)
			return
		}
		if count >= int64(plan.MaxPurchasePerUser) {
			common.ApiErrorT(c, "Purchase limit for this plan has been reached")
			return
		}
	}

	var instruction *BillPaymentInstruction
	switch method {
	case model.PaymentMethodBalance:
		if err := model.PaySubscriptionBillWithBalance(userId, order.TradeNo); err != nil {
			respondBillPayError(c, err)
			return
		}
		instruction = &BillPaymentInstruction{Kind: BillInstructionCompleted}
	case model.PaymentProviderEpay:
		instruction, err = paySubscriptionBillEpay(c, order, plan, req.PaymentMethod)
	case model.PaymentProviderStripe:
		instruction, err = paySubscriptionBillStripe(c, order, plan)
	case model.PaymentProviderCreem:
		instruction, err = paySubscriptionBillCreem(c, order, plan)
	case model.PaymentProviderWaffoPancake:
		instruction, err = paySubscriptionBillWaffoPancake(c, order, plan)
	default:
		common.ApiErrorT(c, "Unsupported payment method")
		return
	}
	if err != nil {
		respondBillPayError(c, err)
		return
	}
	common.ApiSuccess(c, instruction)
}

func respondBillPayError(c *gin.Context, err error) {
	if errors.Is(err, model.ErrBillNotFound) {
		common.ApiError(c, common.NewMessage("Bill not found"))
		return
	}
	common.ApiError(c, err)
}

// CancelBill closes a pending bill on user request.
func CancelBill(c *gin.Context) {
	if err := model.CancelBill(c.GetInt("id"), c.Param("trade_no")); err != nil {
		respondBillPayError(c, err)
		return
	}
	common.ApiSuccess(c, nil)
}
