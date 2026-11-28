package service

import (
	"context"
	"sync"
	"sync/atomic"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/logger"
	"github.com/QuantumNous/new-api/model"

	"github.com/bytedance/gopkg/util/gopool"
)

const (
	subscriptionBillExpiryTickInterval = 1 * time.Minute
	subscriptionBillExpiryBatchSize    = 200
)

var (
	subscriptionBillExpiryOnce    sync.Once
	subscriptionBillExpiryRunning atomic.Bool
)

// StartSubscriptionBillExpiryTask closes pending subscription bills whose
// payment window has elapsed. Payment itself also checks the deadline, so a
// delayed sweep can never accept a payment for an expired bill.
func StartSubscriptionBillExpiryTask() {
	subscriptionBillExpiryOnce.Do(func() {
		if !common.IsMasterNode {
			return
		}
		gopool.Go(func() {
			logger.LogInfo(context.Background(), common.LogText("subscription bill expiry task started: tick=%s", subscriptionBillExpiryTickInterval))
			ticker := time.NewTicker(subscriptionBillExpiryTickInterval)
			defer ticker.Stop()

			runSubscriptionBillExpiryOnce()
			for range ticker.C {
				runSubscriptionBillExpiryOnce()
			}
		})
	})
}

func runSubscriptionBillExpiryOnce() {
	if !subscriptionBillExpiryRunning.CompareAndSwap(false, true) {
		return
	}
	defer subscriptionBillExpiryRunning.Store(false)

	ctx := context.Background()
	total := 0
	for {
		expired, err := model.ExpireOverdueSubscriptionBills(subscriptionBillExpiryBatchSize)
		if err != nil {
			logger.LogWarn(ctx, common.LogText("subscription bill expiry task failed: %v", err))
			return
		}
		if expired == 0 {
			break
		}
		total += expired
		if expired < subscriptionBillExpiryBatchSize {
			break
		}
	}
	if common.DebugEnabled && total > 0 {
		logger.LogDebug(ctx, "subscription bill expiry: cancelled_count=%d", total)
	}
}
