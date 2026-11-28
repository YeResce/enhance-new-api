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

// Team maintenance task (TEAM_SUBSCRIPTION_PLAN.md §11.1): subscription
// expiry/grace transitions, invitation expiry with seat release, and (once
// the quota engine lands) the monthly cycle reset. Runs every minute on the
// master node, mirroring StartSubscriptionQuotaResetTask.
const (
	teamMaintenanceTickInterval = 1 * time.Minute
	teamMaintenanceBatchSize    = 300
)

var (
	teamMaintenanceOnce    sync.Once
	teamMaintenanceRunning atomic.Bool
)

func StartTeamMaintenanceTask() {
	teamMaintenanceOnce.Do(func() {
		if !common.IsMasterNode {
			return
		}
		gopool.Go(func() {
			logger.LogInfo(context.Background(), common.LogText("team maintenance task started: tick=%s", teamMaintenanceTickInterval))
			ticker := time.NewTicker(teamMaintenanceTickInterval)
			defer ticker.Stop()

			runTeamMaintenanceOnce()
			for range ticker.C {
				runTeamMaintenanceOnce()
			}
		})
	})
}

func runTeamMaintenanceOnce() {
	if !teamMaintenanceRunning.CompareAndSwap(false, true) {
		return
	}
	defer teamMaintenanceRunning.Store(false)

	ctx := context.Background()
	expiredInvitations, err := model.ExpireTeamInvitations(teamMaintenanceBatchSize)
	if err != nil {
		logger.LogWarn(ctx, common.LogText("team invitation expiry failed: %v", err))
	}
	expiredSubscriptions, err := model.ExpireDueTeamSubscriptions(teamMaintenanceBatchSize)
	if err != nil {
		logger.LogWarn(ctx, common.LogText("team subscription expiry failed: %v", err))
	}
	refundedSeats, err := model.RefundUnactivatedTeamSeats(teamMaintenanceBatchSize)
	if err != nil {
		logger.LogWarn(ctx, common.LogText("team seat refund failed: %v", err))
	}
	if err := model.FreezeDueTeamSubscriptions(teamMaintenanceBatchSize); err != nil {
		logger.LogWarn(ctx, common.LogText("team subscription freeze failed: %v", err))
	}
	resetCycles, err := model.ResetDueTeamCycles(teamMaintenanceBatchSize)
	if err != nil {
		logger.LogWarn(ctx, common.LogText("team cycle reset failed: %v", err))
	}
	if common.DebugEnabled && (expiredInvitations > 0 || expiredSubscriptions > 0 || refundedSeats > 0 || resetCycles > 0) {
		logger.LogDebug(ctx, "team maintenance: expired_invitations=%d, expired_subscriptions=%d, refunded_seats=%d, reset_cycles=%d", expiredInvitations, expiredSubscriptions, refundedSeats, resetCycles)
	}
}
