package service

import (
	"sync"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/relaykit/dto"

	"github.com/bytedance/gopkg/util/gopool"
)

// Team notifications (TEAM_SUBSCRIPTION_PLAN.md §11.1): invitations, member
// joins, seat locks, purchase receipts and subscription expiry reminders.
// Failures are logged and never break the business flow.

// notifyTeamUser loads the recipient's email and settings, then dispatches
// through the user's preferred channel. Runs on the gopool.
func notifyTeamUser(userId int, lang string, titleKey string, contentKey string, params map[string]any, notifyType string) {
	gopool.Go(func() {
		user, err := model.GetUserById(userId, false)
		if err != nil {
			common.SysLog(common.LogText("team notify: user %d not found: %s", userId, err.Error()))
			return
		}
		setting := user.GetSetting()
		title := i18n.Translate(lang, titleKey, params)
		content := i18n.Translate(lang, contentKey, params)
		if err := NotifyUser(userId, user.Email, setting, dto.NewNotify(notifyType, title, content, nil)); err != nil {
			common.SysLog(common.LogText("team notify failed for user %d: %s", userId, err.Error()))
		}
	})
}

func NotifyTeamInvitation(inviteeUserId int, teamName string) {
	notifyTeamUser(inviteeUserId, "", i18n.MsgTeamNotifyInvitationTitle,
		i18n.MsgTeamNotifyInvitationContent,
		map[string]any{"Team": teamName}, dto.NotifyTypeTeamInvitation)
}

func NotifyTeamMemberJoined(ownerId int, username string, teamName string) {
	notifyTeamUser(ownerId, "", i18n.MsgTeamNotifyJoinedTitle,
		i18n.MsgTeamNotifyJoinedContent,
		map[string]any{"Username": username, "Team": teamName}, dto.NotifyTypeTeamJoined)
}

func NotifyTeamSeatLocked(userId int, teamName string, reason string) {
	notifyTeamUser(userId, "", i18n.MsgTeamNotifySeatLockedTitle,
		i18n.MsgTeamNotifySeatLockedContent,
		map[string]any{"Team": teamName, "Reason": reason}, dto.NotifyTypeTeamSeatLocked)
}

func NotifyTeamPurchase(userId int, detail string) {
	notifyTeamUser(userId, "", i18n.MsgTeamNotifyPurchaseTitle,
		i18n.MsgTeamNotifyPurchaseContent,
		map[string]any{"Detail": detail}, dto.NotifyTypeTeamPurchase)
}

// subscriptionReminderDays are the remaining-day marks that earn an expiry
// reminder (§11.1 到期 7/3/1 天).
var subscriptionReminderDays = map[int]bool{7: true, 3: true, 1: true}

// reminderDedup keeps one reminder per subscription per day mark; the
// maintenance task is master-only, so an in-process map is enough.
var reminderDedup sync.Map // key: "<subId>:<day>" -> struct{}

// NotifyTeamSubscriptionExpiring sends the 7/3/1-day reminders for one
// subscription and returns whether a reminder fired.
func NotifyTeamSubscriptionExpiring(sub *model.TeamSubscription, teamName string, now int64) bool {
	remainingDays := int((sub.EndTime - now) / 86400)
	if !subscriptionReminderDays[remainingDays] {
		return false
	}
	key := common.LogText("%d:%d", sub.Id, remainingDays)
	if _, loaded := reminderDedup.LoadOrStore(key, struct{}{}); loaded {
		return false
	}
	notifyTeamUser(sub.TeamId, "", i18n.MsgTeamNotifyExpiringTitle,
		i18n.MsgTeamNotifyExpiringContent,
		map[string]any{"Team": teamName, "Days": remainingDays}, dto.NotifyTypeTeamExpiring)
	return true
}
