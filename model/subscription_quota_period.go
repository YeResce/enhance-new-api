package model

import (
	"errors"
	"math"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
)

var ErrIndependentSubscriptionQuota = errors.New("subscription quota insufficient")

type SubscriptionQuotaPeriod struct {
	SubscriptionId int   `gorm:"primaryKey;autoIncrement:false"`
	Period         int64 `gorm:"primaryKey;autoIncrement:false"`
	Total          int64
	Used           int64
}

type SubscriptionQuotaCharge struct {
	RequestId      string `gorm:"primaryKey;type:varchar(64)"`
	SubscriptionId int
	Period         int64
	Charged        int64
	Requested      int64
	Settled        bool
}

func archiveSubscriptionQuotaPeriod(tx *gorm.DB, sub *UserSubscription) error {
	if sub.QuotaPeriod == 0 {
		return nil
	}
	period := SubscriptionQuotaPeriod{
		SubscriptionId: sub.Id, Period: sub.QuotaPeriod, Total: sub.AmountTotal, Used: sub.AmountUsed,
	}
	if err := tx.Create(&period).Error; err != nil {
		return err
	}
	sub.QuotaPeriod++
	return nil
}

// ReserveIndependentSubscription checks the current key and requires a
// positive quota balance even if the estimated charge is zero.
func ReserveIndependentSubscription(requestId string, userId, subscriptionId int, keyDigest string, amount int64) (*SubscriptionPreConsumeResult, error) {
	if requestId == "" || len(requestId) > 64 || userId <= 0 || subscriptionId <= 0 || keyDigest == "" || amount < 0 || amount > common.MaxQuota {
		return nil, ErrIndependentSubscriptionQuota
	}
	now := GetDBTimestamp()
	result := &SubscriptionPreConsumeResult{}
	err := DB.Transaction(func(tx *gorm.DB) error {
		user, err := lockIndependentBillingUser(tx, userId)
		if err != nil {
			return err
		}
		if !user.IndependentBillingActive || user.Status != common.UserStatusEnabled {
			return ErrIndependentSubscriptionQuota
		}
		var sub UserSubscription
		if err := lockForUpdate(tx).First(&sub, "id = ? AND user_id = ? AND status = ? AND end_time > ?",
			subscriptionId, userId, "active", now).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrIndependentSubscriptionQuota
			}
			return err
		}
		var key SubscriptionAPIKey
		if err := tx.Select("subscription_id").First(&key, "subscription_id = ? AND digest = ?", sub.Id, keyDigest).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrIndependentSubscriptionQuota
			}
			return err
		}
		plan, err := getSubscriptionPlanByIdTx(tx, sub.PlanId)
		if err != nil {
			return err
		}
		if err := maybeResetUserSubscriptionWithPlanTx(tx, &sub, plan, now); err != nil {
			return err
		}
		var charge SubscriptionQuotaCharge
		err = tx.First(&charge, "request_id = ?", requestId).Error
		if err == nil {
			if charge.SubscriptionId != sub.Id || charge.Period != sub.QuotaPeriod || charge.Settled || charge.Charged != amount {
				return ErrIndependentSubscriptionQuota
			}
			*result = SubscriptionPreConsumeResult{
				UserSubscriptionId: sub.Id, PreConsumed: charge.Charged, AmountTotal: sub.AmountTotal,
				AmountUsedBefore: sub.AmountUsed, AmountUsedAfter: sub.AmountUsed,
			}
			return nil
		}
		if !errors.Is(err, gorm.ErrRecordNotFound) {
			return err
		}
		available := subscriptionQuotaAvailable(sub.AmountTotal, sub.AmountUsed)
		if available <= 0 || amount > available {
			return ErrIndependentSubscriptionQuota
		}
		sub.QuotaPeriod = max(sub.QuotaPeriod, 1)
		charge = SubscriptionQuotaCharge{RequestId: requestId, SubscriptionId: sub.Id, Period: sub.QuotaPeriod, Charged: amount, Requested: amount}
		if err := tx.Create(&charge).Error; err != nil {
			return err
		}
		*result = SubscriptionPreConsumeResult{
			UserSubscriptionId: sub.Id, PreConsumed: amount, AmountTotal: sub.AmountTotal,
			AmountUsedBefore: sub.AmountUsed, AmountUsedAfter: sub.AmountUsed + amount,
		}
		sub.AmountUsed += amount
		return tx.Save(&sub).Error
	})
	return result, err
}

func subscriptionQuotaAvailable(total, used int64) int64 {
	if total <= 0 {
		return math.MaxInt64 - used
	}
	return max(total-used, 0)
}

// AdjustIndependentSubscription sets the request's total charge. Reservations
// require sufficient balance in the current period. Settlement and refunds
// use the original period and return the amount actually charged.
func AdjustIndependentSubscription(requestId string, subscriptionId int, target int64, reserve bool) (int64, error) {
	if requestId == "" || subscriptionId <= 0 || target < 0 || target > common.MaxQuota {
		return 0, ErrIndependentSubscriptionQuota
	}
	now := GetDBTimestamp()
	var charged int64
	err := DB.Transaction(func(tx *gorm.DB) error {
		if common.UsingMainDatabase(common.DatabaseTypeSQLite) {
			if err := tx.Model(&UserSubscription{}).Where("id = ?", subscriptionId).
				UpdateColumn("amount_used", gorm.Expr("amount_used")).Error; err != nil {
				return err
			}
		}
		var sub UserSubscription
		if err := lockForUpdate(tx).First(&sub, subscriptionId).Error; err != nil {
			return err
		}
		var charge SubscriptionQuotaCharge
		if err := lockForUpdate(tx).First(&charge, "request_id = ? AND subscription_id = ?", requestId, subscriptionId).Error; err != nil {
			return err
		}
		if charge.Settled && reserve {
			return ErrIndependentSubscriptionQuota
		}
		if charge.Settled && charge.Requested == target {
			charged = charge.Charged
			return nil
		}
		if sub.NextResetTime > 0 && sub.NextResetTime <= now {
			plan, err := getSubscriptionPlanByIdTx(tx, sub.PlanId)
			if err != nil {
				return err
			}
			if err := maybeResetUserSubscriptionWithPlanTx(tx, &sub, plan, now); err != nil {
				return err
			}
		}
		period := SubscriptionQuotaPeriod{SubscriptionId: sub.Id, Period: charge.Period, Total: sub.AmountTotal, Used: sub.AmountUsed}
		isCurrent := charge.Period == sub.QuotaPeriod
		if reserve && (!isCurrent || sub.EndTime <= now || sub.Status != "active") {
			return ErrIndependentSubscriptionQuota
		}
		if !isCurrent {
			if err := tx.First(&period, "subscription_id = ? AND period = ?", sub.Id, charge.Period).Error; err != nil {
				return err
			}
		}
		delta := target - charge.Charged
		if delta > 0 {
			available := subscriptionQuotaAvailable(period.Total, period.Used)
			if reserve && delta > available {
				return ErrIndependentSubscriptionQuota
			}
			delta = min(delta, available)
		}
		period.Used = max(period.Used+delta, 0)
		charge.Charged += delta
		charge.Requested = target
		charge.Settled = !reserve
		charged = charge.Charged
		if isCurrent {
			if err := tx.Model(&sub).UpdateColumn("amount_used", period.Used).Error; err != nil {
				return err
			}
		} else if err := tx.Model(&period).UpdateColumn("used", period.Used).Error; err != nil {
			return err
		}
		return tx.Save(&charge).Error
	})
	return charged, err
}
