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
	reminders := sendTeamExpiryReminders()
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
	if common.DebugEnabled && (expiredInvitations > 0 || expiredSubscriptions > 0 || refundedSeats > 0 || resetCycles > 0 || reminders > 0) {
		logger.LogDebug(ctx, "team maintenance: expired_invitations=%d, expired_subscriptions=%d, refunded_seats=%d, reset_cycles=%d, reminders=%d", expiredInvitations, expiredSubscriptions, refundedSeats, resetCycles, reminders)
	}
}

// sendTeamExpiryReminders fires the 7/3/1-day expiry reminders (§11.1) for
// subscriptions that are about to end. Deduplication happens per subscription
// and day mark inside NotifyTeamSubscriptionExpiring.
func sendTeamExpiryReminders() int {
	subs, err := model.ListExpiringTeamSubscriptions(7 * 24 * 3600)
	if err != nil {
		return 0
	}
	sent := 0
	for _, sub := range subs {
		team, err := model.GetTeamById(sub.TeamId)
		if err != nil {
			continue
		}
		if NotifyTeamSubscriptionExpiring(sub, team.Name, common.GetTimestamp()) {
			sent++
		}
	}
	return sent
}
