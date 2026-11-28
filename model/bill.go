package model

import (
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/shopspring/decimal"
	"gorm.io/gorm"
)

// Bill kinds. A bill is a read model over three existing tables: wallet
// top-ups are TopUp rows, subscriptions are SubscriptionOrder rows, and
// redemption-code credits are Redemption rows that have been redeemed.
// Completed subscription orders are mirrored into TopUp rows, so the
// wallet-top-up side excludes any trade_no that already exists as a
// subscription order.
const (
	BillKindWalletTopUp  = "wallet_topup"
	BillKindSubscription = "subscription"
	BillKindRedemption   = "redemption"
	BillKindTeam         = "team"
)

// BillRedemptionTradeNoPrefix marks the synthetic bill number of a redemption
// credit. Redemptions have no payment trade number of their own.
const BillRedemptionTradeNoPrefix = "REDEEM-"

var (
	ErrBillNotFound        = errors.New("bill not found")
	ErrBillNotPayable      = common.NewMessage("This bill cannot be paid")
	ErrBillPaymentConflict = common.NewMessage("A payment has already been started for this bill")
	ErrBillExpired         = common.NewMessage("This bill has expired. Please create a new one.")
)

// subscriptionBillPaymentWindowSeconds is how long a pending subscription
// bill can be paid. After it elapses the bill is cancelled automatically and
// the user has to create a new one.
const subscriptionBillPaymentWindowSeconds int64 = 10 * 60

// BillItem is one row in the unified bill list and the common part of a bill
// detail. PlanId/PlanTitle are set for subscription bills; RedemptionCodeId /
// RedemptionCodeName are set for redemption bills; CreditQuota is the wallet
// quota credited by a successful balance bill.
type BillItem struct {
	TradeNo            string  `json:"trade_no"`
	Kind               string  `json:"kind"`
	Status             string  `json:"status"`
	Money              float64 `json:"money"`
	Amount             int64   `json:"amount"`
	CreditQuota        int64   `json:"credit_quota"`
	PaymentMethod      string  `json:"payment_method"`
	PaymentProvider    string  `json:"payment_provider"`
	CreateTime         int64   `json:"create_time"`
	CompleteTime       int64   `json:"complete_time"`
	UserId             int     `json:"user_id"`
	PlanId             int     `json:"plan_id"`
	PlanTitle          string  `json:"plan_title"`
	RedemptionCodeId   int     `json:"redemption_code_id,omitempty"`
	RedemptionCodeName string  `json:"redemption_code_name,omitempty"`
	TeamId             int     `json:"team_id,omitempty"`
	TeamName           string  `json:"team_name,omitempty"`
	// TeamAction is the team order kind: seat, renewal or addon.
	TeamAction   string `json:"team_action,omitempty"`
	Seats        int    `json:"seats,omitempty"`
	TeamPlanId   int    `json:"-"`
	TeamPlanName string `json:"team_plan_name,omitempty"`
	TeamPackId   int    `json:"-"`
	TeamPackName string `json:"team_pack_name,omitempty"`
}

// BillDetail adds subscription-specific payment information to a BillItem.
type BillDetail struct {
	BillItem
	Plan                 *SubscriptionPlan `json:"plan,omitempty"`
	Payable              bool              `json:"payable"`
	AllowBalancePay      bool              `json:"allow_balance_pay"`
	PurchaseLimitReached bool              `json:"purchase_limit_reached"`
	BalanceCost          int64             `json:"balance_cost"`
	ExpiresAt            int64             `json:"expires_at"`
}

// BillListQuery describes one page of bills. All=true lists every user
// (administrator view) and skips the user-side time window.
type BillListQuery struct {
	UserId   int
	All      bool
	Keyword  string
	Kind     string
	Status   string
	PageInfo *common.PageInfo
}

// billTableNames resolves the physical table names, including any configured
// or test-only table prefix, so the union query stays prefix-safe.
func billTableNames() (string, string, string, string) {
	return DB.NamingStrategy.TableName("TopUp"),
		DB.NamingStrategy.TableName("SubscriptionOrder"),
		DB.NamingStrategy.TableName("Redemption"),
		DB.NamingStrategy.TableName("TeamOrder")
}

func normalizeBillKind(kind string) string {
	switch strings.TrimSpace(kind) {
	case BillKindWalletTopUp:
		return BillKindWalletTopUp
	case BillKindSubscription:
		return BillKindSubscription
	case BillKindRedemption:
		return BillKindRedemption
	case BillKindTeam:
		return BillKindTeam
	default:
		return ""
	}
}

func normalizeBillStatus(status string) string {
	switch strings.TrimSpace(status) {
	case common.TopUpStatusPending, common.TopUpStatusSuccess, common.TopUpStatusFailed,
		common.TopUpStatusExpired, common.TopUpStatusCancelled:
		return strings.TrimSpace(status)
	default:
		return ""
	}
}

func subscriptionBillExpiresAt(order *SubscriptionOrder) int64 {
	if order == nil || order.CreateTime <= 0 {
		return 0
	}
	return order.CreateTime + subscriptionBillPaymentWindowSeconds
}

func isSubscriptionBillOverdue(order *SubscriptionOrder, now int64) bool {
	expiresAt := subscriptionBillExpiresAt(order)
	return expiresAt > 0 && now >= expiresAt
}

// expireSubscriptionBill moves a still-pending bill to a terminal status.
// The conditional update keeps a concurrently completed payment untouched.
func expireSubscriptionBill(orderId int, status string) (bool, error) {
	if orderId <= 0 || status == "" {
		return false, errors.New("invalid subscription bill")
	}
	result := DB.Model(&SubscriptionOrder{}).
		Where("id = ? AND status = ?", orderId, common.TopUpStatusPending).
		Updates(map[string]any{
			"status":        status,
			"complete_time": common.GetTimestamp(),
		})
	if result.Error != nil {
		return false, result.Error
	}
	return result.RowsAffected > 0, nil
}

// ExpireOverdueSubscriptionBills cancels pending subscription bills whose
// payment window has elapsed. It returns how many bills were cancelled.
func ExpireOverdueSubscriptionBills(limit int) (int, error) {
	if limit <= 0 {
		limit = 200
	}
	cutoff := common.GetTimestamp() - subscriptionBillPaymentWindowSeconds
	var ids []int
	if err := DB.Model(&SubscriptionOrder{}).
		Where("status = ? AND create_time > 0 AND create_time <= ?", common.TopUpStatusPending, cutoff).
		Order("id asc").
		Limit(limit).
		Pluck("id", &ids).Error; err != nil {
		return 0, err
	}
	if len(ids) == 0 {
		return 0, nil
	}
	result := DB.Model(&SubscriptionOrder{}).
		Where("id IN ? AND status = ?", ids, common.TopUpStatusPending).
		Updates(map[string]any{
			"status":        common.TopUpStatusExpired,
			"complete_time": common.GetTimestamp(),
		})
	if result.Error != nil {
		return 0, result.Error
	}
	return int(result.RowsAffected), nil
}

// CancelSubscriptionBill closes a pending subscription bill on user request.
func CancelSubscriptionBill(userId int, tradeNo string) error {
	tradeNo = strings.TrimSpace(tradeNo)
	if userId <= 0 || tradeNo == "" {
		return ErrBillNotFound
	}
	refCol := "`trade_no`"
	if common.UsingMainDatabase(common.DatabaseTypePostgreSQL) {
		refCol = `"trade_no"`
	}
	expiredBillId := 0
	err := DB.Transaction(func(tx *gorm.DB) error {
		var order SubscriptionOrder
		if err := lockForUpdate(tx).Where(refCol+" = ?", tradeNo).First(&order).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrBillNotFound
			}
			return err
		}
		if order.UserId != userId {
			return ErrBillNotFound
		}
		if order.Status != common.TopUpStatusPending {
			return ErrBillNotPayable
		}
		now := common.GetTimestamp()
		if isSubscriptionBillOverdue(&order, now) {
			expiredBillId = order.Id
			return ErrBillExpired
		}
		return tx.Model(&SubscriptionOrder{}).
			Where("id = ? AND status = ?", order.Id, common.TopUpStatusPending).
			Updates(map[string]any{
				"status":        common.TopUpStatusCancelled,
				"complete_time": now,
			}).Error
	})
	// The transaction rolls back on the expiry error, so persist the status
	// change after it finishes.
	expireSubscriptionBillAfterRollback(expiredBillId)
	return err
}

// CancelBill closes a pending bill of any kind on user request.
func CancelBill(userId int, tradeNo string) error {
	if err := CancelSubscriptionBill(userId, tradeNo); !errors.Is(err, ErrBillNotFound) {
		return err
	}

	if topUp := GetTopUpByTradeNo(tradeNo); topUp != nil {
		if topUp.UserId != userId {
			return ErrBillNotFound
		}
		if topUp.Status != common.TopUpStatusPending {
			return ErrBillNotPayable
		}
		result := DB.Model(&TopUp{}).
			Where("id = ? AND status = ?", topUp.Id, common.TopUpStatusPending).
			Update("status", common.TopUpStatusCancelled)
		if result.Error != nil {
			return result.Error
		}
		if result.RowsAffected == 0 {
			return ErrBillNotPayable
		}
		return nil
	}

	if teamOrder, err := GetTeamOrderByTradeNo(tradeNo); err == nil && teamOrder != nil {
		if !isTeamPurchaseKind(teamOrder.Kind) {
			return ErrBillNotFound
		}
		if teamOrder.PayerId != userId {
			return ErrBillNotFound
		}
		if teamOrder.Status != TeamOrderStatusPending {
			return ErrBillNotPayable
		}
		result := DB.Model(&TeamOrder{}).
			Where("id = ? AND status = ?", teamOrder.Id, TeamOrderStatusPending).
			Update("status", TeamOrderStatusCancelled)
		if result.Error != nil {
			return result.Error
		}
		if result.RowsAffected == 0 {
			return ErrBillNotPayable
		}
		return nil
	}

	return ErrBillNotFound
}

// ListBills returns one page of the unified bill list, newest first.
//
// The two order tables are combined with a portable UNION ALL over a derived
// table (no dialect-specific functions) so LIMIT/OFFSET and COUNT run in the
// database instead of loading both tables into memory.
func ListBills(query BillListQuery) ([]BillItem, int64, error) {
	pageInfo := query.PageInfo
	if pageInfo == nil {
		return nil, 0, errors.New("page info is required")
	}
	pageSize := pageInfo.GetPageSize()
	if pageSize <= 0 {
		pageSize = common.ItemsPerPage
	}
	offset := pageInfo.GetStartIdx()
	if offset < 0 {
		offset = 0
	}

	topUpTable, orderTable, redemptionTable, teamOrderTable := billTableNames()
	kind := normalizeBillKind(query.Kind)
	status := normalizeBillStatus(query.Status)

	parts := make([]string, 0, 3)
	args := make([]any, 0, 16)

	if kind == "" || kind == BillKindWalletTopUp {
		conditions := []string{
			"t.trade_no NOT IN (SELECT so.trade_no FROM " + orderTable + " so WHERE so.trade_no IS NOT NULL)",
		}
		sideArgs := make([]any, 0, 4)
		if !query.All {
			conditions = append(conditions, "t.user_id = ?")
			sideArgs = append(sideArgs, query.UserId)
			conditions = append(conditions, "t.create_time >= ?")
			sideArgs = append(sideArgs, topUpQueryCutoff())
		}
		if status != "" {
			conditions = append(conditions, "t.status = ?")
			sideArgs = append(sideArgs, status)
		}
		if query.Keyword != "" {
			pattern, err := sanitizeLikePattern(query.Keyword)
			if err != nil {
				return nil, 0, err
			}
			conditions = append(conditions, "t.trade_no LIKE ? ESCAPE '!'")
			sideArgs = append(sideArgs, pattern)
		}
		parts = append(parts, `SELECT t.trade_no AS trade_no, '`+BillKindWalletTopUp+`' AS kind, t.user_id AS user_id, t.money AS money, t.amount AS amount, t.status AS status, t.payment_method AS payment_method, t.payment_provider AS payment_provider, t.create_time AS create_time, t.complete_time AS complete_time, 0 AS plan_id, 0 AS redemption_code_id, 0 AS team_id, '' AS team_action, 0 AS seats, 0 AS team_plan_id, 0 AS team_pack_id FROM `+topUpTable+` t WHERE `+strings.Join(conditions, " AND "))
		args = append(args, sideArgs...)
	}

	if kind == "" || kind == BillKindSubscription {
		conditions := make([]string, 0, 4)
		sideArgs := make([]any, 0, 4)
		if !query.All {
			conditions = append(conditions, "o.user_id = ?")
			sideArgs = append(sideArgs, query.UserId)
			conditions = append(conditions, "o.create_time >= ?")
			sideArgs = append(sideArgs, topUpQueryCutoff())
		}
		if status != "" {
			conditions = append(conditions, "o.status = ?")
			sideArgs = append(sideArgs, status)
		}
		if query.Keyword != "" {
			pattern, err := sanitizeLikePattern(query.Keyword)
			if err != nil {
				return nil, 0, err
			}
			conditions = append(conditions, "o.trade_no LIKE ? ESCAPE '!'")
			sideArgs = append(sideArgs, pattern)
		}
		whereClause := ""
		if len(conditions) > 0 {
			whereClause = " WHERE " + strings.Join(conditions, " AND ")
		}
		parts = append(parts, `SELECT o.trade_no AS trade_no, '`+BillKindSubscription+`' AS kind, o.user_id AS user_id, o.money AS money, 0 AS amount, o.status AS status, o.payment_method AS payment_method, o.payment_provider AS payment_provider, o.create_time AS create_time, o.complete_time AS complete_time, o.plan_id AS plan_id, 0 AS redemption_code_id, 0 AS team_id, '' AS team_action, 0 AS seats, 0 AS team_plan_id, 0 AS team_pack_id FROM `+orderTable+` o`+whereClause)
		args = append(args, sideArgs...)
	}

	if (kind == "" || kind == BillKindRedemption) && (status == "" || status == common.TopUpStatusSuccess) {
		conditions := []string{
			"r.used_user_id > 0",
			"r.redeemed_time > 0",
		}
		sideArgs := make([]any, 0, 4)
		if !query.All {
			conditions = append(conditions, "r.used_user_id = ?")
			sideArgs = append(sideArgs, query.UserId)
			conditions = append(conditions, "r.redeemed_time >= ?")
			sideArgs = append(sideArgs, topUpQueryCutoff())
		}
		if query.Keyword != "" {
			if id, ok := redemptionIdFromKeyword(query.Keyword); ok {
				conditions = append(conditions, "r.id = ?")
				sideArgs = append(sideArgs, id)
			} else {
				pattern, err := sanitizeLikePattern(query.Keyword)
				if err != nil {
					return nil, 0, err
				}
				conditions = append(conditions, "r.name LIKE ? ESCAPE '!'")
				sideArgs = append(sideArgs, pattern)
			}
		}
		// The table's soft-delete column is intentionally not filtered: a
		// redeemed code keeps its credit history even after the code row is
		// cleaned up.
		parts = append(parts, `SELECT '' AS trade_no, '`+BillKindRedemption+`' AS kind, r.used_user_id AS user_id, 0 AS money, r.quota AS amount, '`+common.TopUpStatusSuccess+`' AS status, '`+PaymentMethodRedemption+`' AS payment_method, '`+PaymentProviderRedemption+`' AS payment_provider, r.redeemed_time AS create_time, r.redeemed_time AS complete_time, 0 AS plan_id, r.id AS redemption_code_id, 0 AS team_id, '' AS team_action, 0 AS seats, 0 AS team_plan_id, 0 AS team_pack_id FROM `+redemptionTable+` r WHERE `+strings.Join(conditions, " AND "))
		args = append(args, sideArgs...)
	}

	if kind == "" || kind == BillKindTeam {
		conditions := []string{
			// Seat purchases, renewals and add-on packs are wallet bills; seat
			// refunds are not purchases.
			"tmo.kind IN ('" + TeamOrderKindSeat + "', '" + TeamOrderKindRenewal + "', '" + TeamOrderKindAddon + "')",
		}
		sideArgs := make([]any, 0, 4)
		if !query.All {
			conditions = append(conditions, "tmo.payer_id = ?")
			sideArgs = append(sideArgs, query.UserId)
			conditions = append(conditions, "tmo.create_time >= ?")
			sideArgs = append(sideArgs, topUpQueryCutoff())
		}
		if status != "" {
			conditions = append(conditions, "tmo.status = ?")
			sideArgs = append(sideArgs, status)
		}
		if query.Keyword != "" {
			pattern, err := sanitizeLikePattern(query.Keyword)
			if err != nil {
				return nil, 0, err
			}
			conditions = append(conditions, "tmo.trade_no LIKE ? ESCAPE '!'")
			sideArgs = append(sideArgs, pattern)
		}
		parts = append(parts, `SELECT tmo.trade_no AS trade_no, '`+BillKindTeam+`' AS kind, tmo.payer_id AS user_id, tmo.money AS money, 0 AS amount, tmo.status AS status, tmo.payment_method AS payment_method, tmo.provider AS payment_provider, tmo.create_time AS create_time, tmo.complete_time AS complete_time, 0 AS plan_id, 0 AS redemption_code_id, tmo.team_id AS team_id, tmo.kind AS team_action, tmo.seats AS seats, tmo.plan_id AS team_plan_id, tmo.pack_id AS team_pack_id FROM `+teamOrderTable+` tmo WHERE `+strings.Join(conditions, " AND "))
		args = append(args, sideArgs...)
	}

	if len(parts) == 0 {
		// e.g. a redemption bill filter combined with a non-success status
		return []BillItem{}, 0, nil
	}

	body := strings.Join(parts, " UNION ALL ")

	var total int64
	if err := DB.Raw("SELECT COUNT(*) FROM ("+body+") AS bills", args...).Scan(&total).Error; err != nil {
		return nil, 0, err
	}

	items := make([]BillItem, 0, pageSize)
	pageArgs := append(append([]any{}, args...), pageSize, offset)
	if err := DB.Raw("SELECT * FROM ("+body+") AS bills ORDER BY create_time DESC, trade_no DESC, redemption_code_id DESC LIMIT ? OFFSET ?", pageArgs...).Scan(&items).Error; err != nil {
		return nil, 0, err
	}
	if len(items) == 0 {
		return items, total, nil
	}

	redemptionIds := make([]int, 0, len(items))
	for i := range items {
		switch items[i].Kind {
		case BillKindRedemption:
			items[i].TradeNo = redemptionTradeNo(items[i].RedemptionCodeId)
			items[i].CreditQuota = items[i].Amount
			redemptionIds = append(redemptionIds, items[i].RedemptionCodeId)
		case BillKindWalletTopUp:
			items[i].CreditQuota = walletTopUpCreditQuota(items[i].Money, items[i].Amount, items[i].PaymentProvider)
		}
	}

	if len(redemptionIds) > 0 {
		var codes []Redemption
		if err := DB.Unscoped().Select("id", "name").Where("id IN ?", redemptionIds).Find(&codes).Error; err != nil {
			return nil, 0, err
		}
		names := make(map[int]string, len(codes))
		for _, code := range codes {
			names[code.Id] = code.Name
		}
		for i := range items {
			if items[i].Kind == BillKindRedemption {
				items[i].RedemptionCodeName = names[items[i].RedemptionCodeId]
			}
		}
	}

	planIds := make([]int, 0, len(items))
	seen := make(map[int]bool, len(items))
	for _, item := range items {
		if item.Kind != BillKindSubscription || item.PlanId <= 0 || seen[item.PlanId] {
			continue
		}
		seen[item.PlanId] = true
		planIds = append(planIds, item.PlanId)
	}
	if len(planIds) > 0 {
		var plans []SubscriptionPlan
		if err := DB.Select("id", "title").Where("id IN ?", planIds).Find(&plans).Error; err != nil {
			return nil, 0, err
		}
		titles := make(map[int]string, len(plans))
		for _, plan := range plans {
			titles[plan.Id] = plan.Title
		}
		for i := range items {
			items[i].PlanTitle = titles[items[i].PlanId]
		}
	}

	teamIds := make([]int, 0, len(items))
	teamPlanIds := make([]int, 0, len(items))
	teamPackIds := make([]int, 0, len(items))
	seenTeam := make(map[int]bool, len(items))
	seenTeamPlan := make(map[int]bool, len(items))
	seenTeamPack := make(map[int]bool, len(items))
	for _, item := range items {
		if item.Kind != BillKindTeam {
			continue
		}
		if item.TeamId > 0 && !seenTeam[item.TeamId] {
			seenTeam[item.TeamId] = true
			teamIds = append(teamIds, item.TeamId)
		}
		if item.TeamPlanId > 0 && !seenTeamPlan[item.TeamPlanId] {
			seenTeamPlan[item.TeamPlanId] = true
			teamPlanIds = append(teamPlanIds, item.TeamPlanId)
		}
		if item.TeamPackId > 0 && !seenTeamPack[item.TeamPackId] {
			seenTeamPack[item.TeamPackId] = true
			teamPackIds = append(teamPackIds, item.TeamPackId)
		}
	}
	if len(teamIds) > 0 {
		var teams []Team
		if err := DB.Select("id", "name").Where("id IN ?", teamIds).Find(&teams).Error; err != nil {
			return nil, 0, err
		}
		names := make(map[int]string, len(teams))
		for _, team := range teams {
			names[team.Id] = team.Name
		}
		for i := range items {
			if items[i].Kind == BillKindTeam {
				items[i].TeamName = names[items[i].TeamId]
			}
		}
	}
	if len(teamPlanIds) > 0 {
		var plans []TeamPlan
		if err := DB.Select("id", "title").Where("id IN ?", teamPlanIds).Find(&plans).Error; err != nil {
			return nil, 0, err
		}
		titles := make(map[int]string, len(plans))
		for _, plan := range plans {
			titles[plan.Id] = plan.Title
		}
		for i := range items {
			if items[i].Kind == BillKindTeam {
				items[i].TeamPlanName = titles[items[i].TeamPlanId]
			}
		}
	}
	if len(teamPackIds) > 0 {
		var packs []TeamQuotaPack
		if err := DB.Select("id", "name").Where("id IN ?", teamPackIds).Find(&packs).Error; err != nil {
			return nil, 0, err
		}
		names := make(map[int]string, len(packs))
		for _, pack := range packs {
			names[pack.Id] = pack.Name
		}
		for i := range items {
			if items[i].Kind == BillKindTeam {
				items[i].TeamPackName = names[items[i].TeamPackId]
			}
		}
	}

	return items, total, nil
}

func redemptionTradeNo(id int) string {
	return fmt.Sprintf("%s%d", BillRedemptionTradeNoPrefix, id)
}

func parseRedemptionTradeNo(tradeNo string) (int, bool) {
	suffix, ok := strings.CutPrefix(strings.ToUpper(strings.TrimSpace(tradeNo)), BillRedemptionTradeNoPrefix)
	if !ok {
		return 0, false
	}
	id, err := strconv.Atoi(strings.TrimSpace(suffix))
	if err != nil || id <= 0 {
		return 0, false
	}
	return id, true
}

// redemptionIdFromKeyword accepts both the synthetic bill number (REDEEM-12)
// and a bare redemption ID typed into the bill search box.
func redemptionIdFromKeyword(keyword string) (int, bool) {
	raw := strings.TrimSpace(keyword)
	if id, ok := parseRedemptionTradeNo(raw); ok {
		return id, true
	}
	id, err := strconv.Atoi(raw)
	if err != nil || id <= 0 {
		return 0, false
	}
	return id, true
}

// walletTopUpCreditQuota mirrors the settlement formula of each top-up
// provider so the bill can show the credited balance. Creem stores quota units
// in Amount; the other providers store USD amounts (Stripe settles from Money).
func walletTopUpCreditQuota(money float64, amount int64, provider string) int64 {
	var quota decimal.Decimal
	switch provider {
	case PaymentProviderStripe:
		quota = decimal.NewFromFloat(money).Mul(decimal.NewFromFloat(common.QuotaPerUnit))
	case PaymentProviderCreem, PaymentProviderRedemption:
		quota = decimal.NewFromInt(amount)
	case PaymentProviderEpay, PaymentProviderWaffo, PaymentProviderWaffoPancake:
		quota = decimal.NewFromInt(amount).Mul(decimal.NewFromFloat(common.QuotaPerUnit))
	default:
		return 0
	}
	converted, err := common.WalletQuotaFromDecimalStrict(quota)
	if err != nil {
		return 0
	}
	return int64(converted)
}

func billItemFromTopUp(topUp *TopUp) BillItem {
	return BillItem{
		TradeNo:         topUp.TradeNo,
		Kind:            BillKindWalletTopUp,
		Status:          topUp.Status,
		Money:           topUp.Money,
		Amount:          topUp.Amount,
		CreditQuota:     walletTopUpCreditQuota(topUp.Money, topUp.Amount, topUp.PaymentProvider),
		PaymentMethod:   topUp.PaymentMethod,
		PaymentProvider: topUp.PaymentProvider,
		CreateTime:      topUp.CreateTime,
		CompleteTime:    topUp.CompleteTime,
		UserId:          topUp.UserId,
	}
}

func billItemFromRedemption(redemption *Redemption) BillItem {
	return BillItem{
		TradeNo:            redemptionTradeNo(redemption.Id),
		Kind:               BillKindRedemption,
		Status:             common.TopUpStatusSuccess,
		Amount:             int64(redemption.Quota),
		CreditQuota:        int64(redemption.Quota),
		PaymentMethod:      PaymentMethodRedemption,
		PaymentProvider:    PaymentProviderRedemption,
		CreateTime:         redemption.RedeemedTime,
		CompleteTime:       redemption.RedeemedTime,
		UserId:             redemption.UsedUserId,
		RedemptionCodeId:   redemption.Id,
		RedemptionCodeName: redemption.Name,
	}
}

func billItemFromOrder(order *SubscriptionOrder) BillItem {
	return BillItem{
		TradeNo:         order.TradeNo,
		Kind:            BillKindSubscription,
		Status:          order.Status,
		Money:           order.Money,
		PaymentMethod:   order.PaymentMethod,
		PaymentProvider: order.PaymentProvider,
		CreateTime:      order.CreateTime,
		CompleteTime:    order.CompleteTime,
		UserId:          order.UserId,
		PlanId:          order.PlanId,
	}
}

func isTeamPurchaseKind(kind string) bool {
	switch kind {
	case TeamOrderKindSeat, TeamOrderKindRenewal, TeamOrderKindAddon:
		return true
	default:
		return false
	}
}

func billItemFromTeamOrder(order *TeamOrder) BillItem {
	return BillItem{
		TradeNo:         order.TradeNo,
		Kind:            BillKindTeam,
		Status:          order.Status,
		Money:           order.Money,
		PaymentMethod:   order.PaymentMethod,
		PaymentProvider: order.Provider,
		CreateTime:      order.CreateTime,
		CompleteTime:    order.CompleteTime,
		UserId:          order.PayerId,
		TeamId:          order.TeamId,
		TeamAction:      order.Kind,
		Seats:           order.Seats,
		TeamPlanId:      order.PlanId,
		TeamPackId:      order.PackId,
	}
}

func fillTeamBillItemNames(item *BillItem) {
	if item == nil || item.Kind != BillKindTeam {
		return
	}
	if item.TeamId > 0 {
		if team, err := GetTeamById(item.TeamId); err == nil && team != nil {
			item.TeamName = team.Name
		}
	}
	if item.TeamPlanId > 0 {
		if plan, err := GetTeamPlanById(item.TeamPlanId); err == nil && plan != nil {
			item.TeamPlanName = plan.Title
		}
	}
	if item.TeamPackId > 0 {
		if pack, err := GetTeamQuotaPackById(item.TeamPackId); err == nil && pack != nil {
			item.TeamPackName = pack.Name
		}
	}
}

// BillDetailForViewer returns the bill detail visible to viewerUserId. A zero
// viewer id means an administrator and skips the ownership check; any other
// viewer only sees their own bills, and a foreign bill is reported as missing.
func BillDetailForViewer(viewerUserId int, tradeNo string) (*BillDetail, error) {
	tradeNo = strings.TrimSpace(tradeNo)
	if tradeNo == "" {
		return nil, ErrBillNotFound
	}

	// Redemption credits have no payment order, so their bill number is the
	// reserved synthetic value REDEEM-<redemption id>.
	if id, ok := parseRedemptionTradeNo(tradeNo); ok {
		var redemption Redemption
		if err := DB.Unscoped().Where("id = ?", id).First(&redemption).Error; err != nil {
			return nil, ErrBillNotFound
		}
		if redemption.UsedUserId <= 0 || redemption.RedeemedTime <= 0 {
			return nil, ErrBillNotFound
		}
		if viewerUserId > 0 && redemption.UsedUserId != viewerUserId {
			return nil, ErrBillNotFound
		}
		return &BillDetail{BillItem: billItemFromRedemption(&redemption)}, nil
	}

	if order := GetSubscriptionOrderByTradeNo(tradeNo); order != nil {
		if viewerUserId > 0 && order.UserId != viewerUserId {
			return nil, ErrBillNotFound
		}
		// Lazy expiry keeps the detail correct even between background sweeps.
		if order.Status == common.TopUpStatusPending && isSubscriptionBillOverdue(order, common.GetTimestamp()) {
			if expired, expireErr := expireSubscriptionBill(order.Id, common.TopUpStatusExpired); expireErr == nil && expired {
				order.Status = common.TopUpStatusExpired
				order.CompleteTime = common.GetTimestamp()
			}
		}
		detail := &BillDetail{
			BillItem:  billItemFromOrder(order),
			Payable:   order.Status == common.TopUpStatusPending,
			ExpiresAt: subscriptionBillExpiresAt(order),
		}
		plan, err := GetSubscriptionPlanById(order.PlanId)
		if err != nil || plan == nil {
			detail.Payable = false
			return detail, nil
		}
		detail.Plan = plan
		detail.PlanTitle = plan.Title
		detail.AllowBalancePay = plan.AllowBalancePay == nil || *plan.AllowBalancePay
		if cost, costErr := calcSubscriptionBalanceQuota(order.Money); costErr == nil {
			detail.BalanceCost = int64(cost)
		}
		if plan.MaxPurchasePerUser > 0 {
			count, countErr := CountUserSubscriptionsByPlan(order.UserId, plan.Id)
			if countErr == nil && count >= int64(plan.MaxPurchasePerUser) {
				detail.PurchaseLimitReached = true
			}
		}
		if !plan.Enabled || detail.PurchaseLimitReached {
			detail.Payable = false
		}
		return detail, nil
	}

	if topUp := GetTopUpByTradeNo(tradeNo); topUp != nil {
		if viewerUserId > 0 && topUp.UserId != viewerUserId {
			return nil, ErrBillNotFound
		}
		return &BillDetail{
			BillItem: billItemFromTopUp(topUp),
			Payable:  topUp.Status == common.TopUpStatusPending,
		}, nil
	}

	if teamOrder, err := GetTeamOrderByTradeNo(tradeNo); err == nil && teamOrder != nil {
		if teamOrder.Kind == TeamOrderKindRefund || !isTeamPurchaseKind(teamOrder.Kind) {
			return nil, ErrBillNotFound
		}
		if viewerUserId > 0 && teamOrder.PayerId != viewerUserId {
			return nil, ErrBillNotFound
		}
		item := billItemFromTeamOrder(teamOrder)
		fillTeamBillItemNames(&item)
		detail := &BillDetail{
			BillItem:        item,
			Payable:         teamOrder.Status == TeamOrderStatusPending,
			AllowBalancePay: true,
		}
		if cost, costErr := teamBalanceQuotaFromPrice(teamOrder.Money); costErr == nil {
			detail.BalanceCost = int64(cost)
		}
		return detail, nil
	}

	return nil, ErrBillNotFound
}

// CreateSubscriptionBill creates a pending subscription bill. Payment happens
// later on the bill page, so the order carries no payment provider yet.
func CreateSubscriptionBill(userId int, planId int) (*SubscriptionOrder, error) {
	if userId <= 0 || planId <= 0 {
		return nil, common.NewMessage("Invalid parameters")
	}
	plan, err := GetSubscriptionPlanById(planId)
	if err != nil {
		return nil, err
	}
	if !plan.Enabled {
		return nil, common.NewMessage("Subscription plan is not enabled")
	}
	if plan.PriceAmount < 0 {
		return nil, common.NewMessage("Price cannot be negative")
	}
	if plan.MaxPurchasePerUser > 0 {
		count, err := CountUserSubscriptionsByPlan(userId, planId)
		if err != nil {
			return nil, err
		}
		if count >= int64(plan.MaxPurchasePerUser) {
			return nil, common.NewMessage("Purchase limit for this plan has been reached")
		}
	}

	order := &SubscriptionOrder{
		UserId:     userId,
		PlanId:     plan.Id,
		Money:      plan.PriceAmount,
		TradeNo:    fmt.Sprintf("BILLSUB%d%s%d", userId, common.GetRandomString(8), time.Now().UnixNano()),
		CreateTime: common.GetTimestamp(),
		Status:     common.TopUpStatusPending,
	}
	if err := order.Insert(); err != nil {
		return nil, err
	}
	return order, nil
}

// GetPayableSubscriptionBill loads a pending subscription bill owned by userId.
func GetPayableSubscriptionBill(userId int, tradeNo string) (*SubscriptionOrder, error) {
	tradeNo = strings.TrimSpace(tradeNo)
	if userId <= 0 || tradeNo == "" {
		return nil, ErrBillNotFound
	}
	order := GetSubscriptionOrderByTradeNo(tradeNo)
	if order == nil || order.UserId != userId {
		return nil, ErrBillNotFound
	}
	if order.Status != common.TopUpStatusPending {
		return nil, ErrBillNotPayable
	}
	if isSubscriptionBillOverdue(order, common.GetTimestamp()) {
		if _, err := expireSubscriptionBill(order.Id, common.TopUpStatusExpired); err != nil {
			common.SysError(common.LogText("failed to expire overdue subscription bill %s: %s", order.TradeNo, err.Error()))
		}
		return nil, ErrBillExpired
	}
	return order, nil
}

func subscriptionBillCheckoutProvider(payload string) string {
	if strings.TrimSpace(payload) == "" {
		return ""
	}
	var marker struct {
		CheckoutProvider string `json:"checkout_provider"`
	}
	if err := common.UnmarshalJsonStr(payload, &marker); err != nil {
		return ""
	}
	return strings.TrimSpace(marker.CheckoutProvider)
}

// BeginSubscriptionBillPayment records the payment provider/method on the
// bill and marks which provider's checkout was started. Refusing to switch
// providers keeps an already-issued external checkout from completing the
// order later on (the completion guard also checks the recorded provider).
func BeginSubscriptionBillPayment(tradeNo string, provider string, method string) error {
	tradeNo = strings.TrimSpace(tradeNo)
	if tradeNo == "" {
		return ErrBillNotFound
	}
	refCol := "`trade_no`"
	if common.UsingMainDatabase(common.DatabaseTypePostgreSQL) {
		refCol = `"trade_no"`
	}
	expiredBillId := 0
	err := DB.Transaction(func(tx *gorm.DB) error {
		var order SubscriptionOrder
		if err := lockForUpdate(tx).Where(refCol+" = ?", tradeNo).First(&order).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrBillNotFound
			}
			return err
		}
		if order.Status != common.TopUpStatusPending {
			return ErrBillNotPayable
		}
		if isSubscriptionBillOverdue(&order, common.GetTimestamp()) {
			expiredBillId = order.Id
			return ErrBillExpired
		}
		if existing := subscriptionBillCheckoutProvider(order.ProviderPayload); existing != "" && existing != provider {
			return ErrBillPaymentConflict
		}
		payload, err := common.Marshal(map[string]string{"checkout_provider": provider})
		if err != nil {
			return err
		}
		return tx.Model(&SubscriptionOrder{}).Where(refCol+" = ?", tradeNo).Updates(map[string]any{
			"payment_provider": provider,
			"payment_method":   method,
			"provider_payload": string(payload),
		}).Error
	})
	// The transaction rolls back on the expiry error, so persist the status
	// change after it finishes.
	expireSubscriptionBillAfterRollback(expiredBillId)
	return err
}

func expireSubscriptionBillAfterRollback(orderId int) {
	if orderId <= 0 {
		return
	}
	if _, err := expireSubscriptionBill(orderId, common.TopUpStatusExpired); err != nil {
		common.SysError(common.LogText("failed to expire overdue subscription bill: %s", err.Error()))
	}
}

// PaySubscriptionBillWithBalance completes a pending subscription bill using
// the user's wallet balance. The bill amount snapshot (order.Money) is charged.
func PaySubscriptionBillWithBalance(userId int, tradeNo string) error {
	tradeNo = strings.TrimSpace(tradeNo)
	if userId <= 0 || tradeNo == "" {
		return ErrBillNotFound
	}
	refCol := "`trade_no`"
	if common.UsingMainDatabase(common.DatabaseTypePostgreSQL) {
		refCol = `"trade_no"`
	}

	var logPlanTitle string
	var logMoney float64
	var chargedQuota int
	var upgradeGroup string
	expiredBillId := 0
	err := DB.Transaction(func(tx *gorm.DB) error {
		var order SubscriptionOrder
		if err := lockForUpdate(tx).Where(refCol+" = ?", tradeNo).First(&order).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrBillNotFound
			}
			return err
		}
		if order.UserId != userId {
			return ErrBillNotFound
		}
		if order.Status != common.TopUpStatusPending {
			return ErrBillNotPayable
		}
		if isSubscriptionBillOverdue(&order, common.GetTimestamp()) {
			expiredBillId = order.Id
			return ErrBillExpired
		}

		plan, err := getSubscriptionPlanByIdTx(tx, order.PlanId)
		if err != nil {
			return err
		}
		if !plan.Enabled {
			return common.NewMessage("Subscription plan is not enabled")
		}
		if plan.AllowBalancePay != nil && !*plan.AllowBalancePay {
			return common.NewMessage("This plan does not allow balance redemption")
		}
		requiredQuota, err := calcSubscriptionBalanceQuota(order.Money)
		if err != nil {
			return err
		}

		var user User
		if err := lockForUpdate(tx).Where("id = ?", userId).First(&user).Error; err != nil {
			return err
		}
		if requiredQuota > 0 && user.Quota < requiredQuota {
			return common.NewMessage("Insufficient balance")
		}
		if requiredQuota > 0 {
			if err := tx.Model(&User{}).Where("id = ?", userId).
				Update("quota", gorm.Expr("quota - ?", requiredQuota)).Error; err != nil {
				return err
			}
		}

		subscription, err := CreateUserSubscriptionFromPlanTx(tx, userId, plan, "order")
		if err != nil {
			return err
		}
		if subscription.PrevUserGroup != "" {
			upgradeGroup = strings.TrimSpace(subscription.UpgradeGroup)
		}

		order.Status = common.TopUpStatusSuccess
		order.CompleteTime = common.GetTimestamp()
		order.PaymentMethod = PaymentMethodBalance
		order.PaymentProvider = PaymentProviderBalance
		order.ProviderPayload = fmt.Sprintf("charged_quota=%d", requiredQuota)
		if err := upsertSubscriptionTopUpTx(tx, &order); err != nil {
			return err
		}
		if err := tx.Save(&order).Error; err != nil {
			return err
		}

		logPlanTitle = plan.Title
		logMoney = order.Money
		chargedQuota = requiredQuota
		return nil
	})
	if expiredBillId > 0 {
		expireSubscriptionBillAfterRollback(expiredBillId)
	}
	if err != nil {
		return err
	}

	if chargedQuota > 0 {
		if err := cacheDecrUserQuota(userId, int64(chargedQuota)); err != nil {
			common.SysLog(common.LogText("failed to decrease user quota cache after subscription bill payment: %s", err.Error()))
		}
	}
	if upgradeGroup != "" {
		refreshSubscriptionUserGroupCache(userId, common.LogText("subscription bill payment"))
	}
	RecordLog(userId, LogTypeTopup, common.NewMessage("Subscription purchased with balance, plan: {{plan}}, payment amount: {{amount}}, quota deducted: {{quota}}", map[string]any{
		"plan":   logPlanTitle,
		"amount": fmt.Sprintf("%.2f", logMoney),
		"quota":  chargedQuota,
	}))
	return nil
}
