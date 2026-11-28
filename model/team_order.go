package model

import (
	"errors"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
)

// Order kinds and status (TEAM_SUBSCRIPTION_PLAN.md §7.1 team_orders). The
// first phase pays from wallet balance only; payment_method/provider stay for
// online payment integration later.
const (
	TeamOrderKindSeat    = "seat"
	TeamOrderKindRenewal = "renewal"
	TeamOrderKindAddon   = "addon"
	TeamOrderKindRefund  = "refund"

	TeamOrderStatusPending   = "pending"
	TeamOrderStatusSuccess   = "success"
	TeamOrderStatusExpired   = "expired"
	TeamOrderStatusCancelled = "cancelled"
	TeamOrderStatusRefunded  = "refunded"

	TeamPaymentMethodBalance   = "balance"
	TeamPaymentProviderBalance = "balance"
)

var ErrTeamOrderNotFound = errors.New("team order not found")

type TeamOrder struct {
	Id   int    `json:"id"`
	Kind string `json:"kind" gorm:"type:varchar(16);not null"`

	TeamId int `json:"team_id" gorm:"index"`
	PlanId int `json:"plan_id" gorm:"default:0"`
	PackId int `json:"pack_id" gorm:"default:0"`
	// Seat the refund (or seat purchase) applies to; 0 for pool-wide orders.
	SeatId int `json:"seat_id" gorm:"default:0;index"`

	Seats int     `json:"seats" gorm:"type:int;not null;default:0"`
	Money float64 `json:"money" gorm:"type:decimal(10,6);not null;default:0"`

	TradeNo string `json:"trade_no" gorm:"unique;type:varchar(255);index"`

	Status        string `json:"status" gorm:"type:varchar(16);not null;default:'pending'"`
	PayerId       int    `json:"payer_id" gorm:"index"`
	PaymentMethod string `json:"payment_method" gorm:"type:varchar(50);default:''"`
	Provider      string `json:"provider" gorm:"type:varchar(50);default:''"`

	CreateTime   int64 `json:"create_time" gorm:"bigint"`
	CompleteTime int64 `json:"complete_time" gorm:"bigint"`

	ProviderPayload string `json:"provider_payload" gorm:"type:text"`

	CreatedAt int64 `json:"created_at" gorm:"bigint"`
	UpdatedAt int64 `json:"updated_at" gorm:"bigint"`
}

func (o *TeamOrder) BeforeCreate(tx *gorm.DB) error {
	now := common.GetTimestamp()
	if o.CreateTime == 0 {
		o.CreateTime = now
	}
	o.CreatedAt = now
	o.UpdatedAt = now
	return nil
}

func (o *TeamOrder) BeforeUpdate(tx *gorm.DB) error {
	o.UpdatedAt = common.GetTimestamp()
	return nil
}

func GetTeamOrderByTradeNo(tradeNo string) (*TeamOrder, error) {
	if tradeNo == "" {
		return nil, ErrTeamOrderNotFound
	}
	var order TeamOrder
	if err := DB.First(&order, "trade_no = ?", tradeNo).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, ErrTeamOrderNotFound
		}
		return nil, err
	}
	return &order, nil
}

func ListTeamOrders(teamId int, startIdx int, num int) ([]*TeamOrder, int64, error) {
	var orders []*TeamOrder
	var total int64
	if err := DB.Model(&TeamOrder{}).Where("team_id = ?", teamId).Count(&total).Error; err != nil {
		return nil, 0, err
	}
	err := DB.Where("team_id = ?", teamId).Order("id desc").Limit(num).Offset(startIdx).Find(&orders).Error
	return orders, total, err
}

// HasTeamSeatRefundOrder reports whether the seat already has a successful
// refund order in the current cycle — one refund per seat per cycle (§11.3).
func HasTeamSeatRefundOrder(teamId int, seatId int, cycleStart int64) (bool, error) {
	if seatId <= 0 {
		return false, nil
	}
	var count int64
	err := DB.Model(&TeamOrder{}).
		Where("team_id = ? AND kind = ? AND seat_id = ? AND status = ? AND create_time >= ?",
			teamId, TeamOrderKindRefund, seatId, TeamOrderStatusSuccess, cycleStart).
		Count(&count).Error
	return count > 0, err
}
