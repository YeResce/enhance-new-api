package model

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

func setupInviteRewardTest(t *testing.T) {
	t.Helper()
	truncateTables(t)
	cfg := operation_setting.GetInviteRewardSetting()
	previous := *cfg
	payment := operation_setting.GetPaymentSetting()
	oldPayment := *payment
	oldNew, oldInviter, oldInvitee, oldUnit := common.QuotaForNewUser, common.QuotaForInviter, common.QuotaForInvitee, common.QuotaPerUnit
	cfg.Enabled, cfg.CheckSelfInvite = true, true
	cfg.MinimumTopUpQuota, cfg.HoldDays, cfg.DailyLimit, cfg.LifetimeQuotaLimit, cfg.RiskThreshold, cfg.FreezeDebtThreshold = 10, 7, 10, 0, 2, 0
	payment.ComplianceConfirmed, payment.ComplianceTermsVersion = true, "v1"
	common.QuotaForNewUser, common.QuotaForInviter, common.QuotaForInvitee, common.QuotaPerUnit = 0, 100, 20, 1
	t.Cleanup(func() {
		*cfg, *payment = previous, oldPayment
		common.QuotaForNewUser, common.QuotaForInviter, common.QuotaForInvitee, common.QuotaPerUnit = oldNew, oldInviter, oldInvitee, oldUnit
	})
}

func insertInviteRewardPair(t *testing.T) (*User, *User) {
	t.Helper()
	inviter := &User{Id: 1, Username: "inviter", AffCode: "owner", Email: "owner@gmail.com", Status: common.UserStatusEnabled, RegistrationIP: "192.0.2.10"}
	require.NoError(t, DB.Create(inviter).Error)
	invitee := &User{Id: 2, Username: "invitee", Email: "guest@outlook.com", Status: common.UserStatusEnabled}
	invitee.SetRegistrationContext("198.51.100.10", "test browser", strings.Repeat("a", 64))
	require.NoError(t, DB.Transaction(func(tx *gorm.DB) error { return invitee.InsertWithTx(tx, inviter.Id) }))
	return inviter, invitee
}

func paidInviteTopUp(t *testing.T, userID int, provider, trade string) *TopUp {
	t.Helper()
	order := &TopUp{UserId: userID, Amount: 10, Money: 10, TradeNo: trade, PaymentMethod: provider, PaymentProvider: provider, Status: common.TopUpStatusPending}
	require.NoError(t, order.Insert())
	return order
}

func readInviteReward(t *testing.T, userID int) InviteReward {
	t.Helper()
	var reward InviteReward
	require.NoError(t, DB.Where("invitee_id = ?", userID).First(&reward).Error)
	return reward
}

func readInviteUser(t *testing.T, id int) User {
	t.Helper()
	var user User
	require.NoError(t, DB.First(&user, id).Error)
	return user
}

func TestInviteRewardRegistrationAndPaymentProviders(t *testing.T) {
	for _, provider := range []string{PaymentProviderEpay, PaymentProviderStripe, PaymentProviderCreem, PaymentProviderWaffo, PaymentProviderWaffoPancake} {
		t.Run(provider, func(t *testing.T) {
			setupInviteRewardTest(t)
			inviter, invitee := insertInviteRewardPair(t)
			assert.Zero(t, readInviteUser(t, inviter.Id).AffQuota)
			assert.Zero(t, readInviteUser(t, invitee.Id).Quota)
			assert.Equal(t, 1, readInviteUser(t, inviter.Id).AffCount)
			assert.Equal(t, InviteRewardPending, readInviteReward(t, invitee.Id).Status)
			order := paidInviteTopUp(t, invitee.Id, provider, "paid")
			var err error
			switch provider {
			case PaymentProviderEpay:
				_, err = RechargeEpay(order.TradeNo, "alipay", "203.0.113.1")
			case PaymentProviderStripe:
				err = Recharge(order.TradeNo, "customer", "203.0.113.1")
			case PaymentProviderCreem:
				err = RechargeCreem(order.TradeNo, invitee.Email, "guest", "203.0.113.1")
			case PaymentProviderWaffo:
				err = RechargeWaffo(order.TradeNo, "203.0.113.1")
			case PaymentProviderWaffoPancake:
				err = RechargeWaffoPancake(order.TradeNo)
			}
			require.NoError(t, err)
			reward := readInviteReward(t, invitee.Id)
			assert.Equal(t, InviteRewardQualified, reward.Status)
			assert.Equal(t, order.Id, reward.TopUpID)
			assert.Equal(t, int64(7*86400), reward.ReleaseAt-reward.QualifiedAt)
			_, err = ProcessInviteRewards(context.Background(), reward.ReleaseAt-1)
			require.NoError(t, err)
			assert.Zero(t, readInviteUser(t, inviter.Id).AffQuota)
			assert.Error(t, inviter.TransferAffQuotaToQuota(1))
			_, err = ProcessInviteRewards(context.Background(), reward.ReleaseAt)
			require.NoError(t, err)
			_, err = ProcessInviteRewards(context.Background(), reward.ReleaseAt+1)
			require.NoError(t, err)
			assert.Equal(t, 100, readInviteUser(t, inviter.Id).AffQuota)
			assert.Equal(t, 100, readInviteUser(t, inviter.Id).AffHistoryQuota)
			assert.Equal(t, 30, readInviteUser(t, invitee.Id).Quota)
			assert.Equal(t, InviteRewardGranted, readInviteReward(t, invitee.Id).Status)
		})
	}
}

func TestInviteRewardPasswordAndOAuthRegistrationAreAtomic(t *testing.T) {
	for _, password := range []bool{true, false} {
		t.Run(fmt.Sprint(password), func(t *testing.T) {
			setupInviteRewardTest(t)
			require.NoError(t, DB.Create(&User{Id: 1, Username: "owner", AffCode: "owner"}).Error)
			user := &User{Username: "new-account", Email: "new@outlook.com"}
			if password {
				user.Password = "a-valid-password-2026"
				require.NoError(t, user.Insert(1))
			} else {
				require.NoError(t, DB.Transaction(func(tx *gorm.DB) error { return user.InsertWithTx(tx, 1) }))
				user.FinalizeOAuthUserCreation(1)
			}
			assert.Equal(t, 1, readInviteUser(t, user.Id).InviterId)
			assert.Zero(t, readInviteUser(t, user.Id).Quota)
			assert.Zero(t, readInviteUser(t, 1).AffQuota)
			assert.Equal(t, InviteRewardPending, readInviteReward(t, user.Id).Status)
			rollback := &User{Username: "rollback"}
			require.Error(t, DB.Transaction(func(tx *gorm.DB) error {
				if err := rollback.InsertWithTx(tx, 1); err != nil {
					return err
				}
				return fmt.Errorf("OAuth binding failed")
			}))
			var count int64
			require.NoError(t, DB.Model(&InviteReward{}).Count(&count).Error)
			assert.EqualValues(t, 1, count)
			assert.Equal(t, 1, readInviteUser(t, 1).AffCount)
		})
	}
}

func TestInviteRewardRejectsNonQualifyingCredits(t *testing.T) {
	for _, kind := range []string{"manual", "redemption", "below_minimum", "disabled", "legacy", "invalid_reward", "ineligible_inviter"} {
		t.Run(kind, func(t *testing.T) {
			setupInviteRewardTest(t)
			_, user := insertInviteRewardPair(t)
			order := paidInviteTopUp(t, user.Id, PaymentProviderEpay, "non-qualifying")
			switch kind {
			case "manual":
				require.NoError(t, ManualCompleteTopUp(order.TradeNo, ""))
			case "redemption":
				require.NoError(t, DB.Transaction(func(tx *gorm.DB) error { return creditTopUpQuota(tx, user.Id, 10, nil) }))
			case "below_minimum":
				operation_setting.GetInviteRewardSetting().MinimumTopUpQuota = 11
			case "disabled":
				operation_setting.GetInviteRewardSetting().Enabled = false
			case "ineligible_inviter":
				require.NoError(t, DB.Model(&User{}).Where("id = ?", 1).Update("invite_eligibility", RegistrationIneligible).Error)
			case "invalid_reward":
				common.QuotaForInviter = -1
			case "legacy":
				require.NoError(t, DB.Where("invitee_id = ?", user.Id).Delete(&InviteReward{}).Error)
			}
			if kind != "manual" && kind != "redemption" {
				_, err := RechargeEpay(order.TradeNo, "", "")
				require.NoError(t, err)
			}
			_, err := ProcessInviteRewards(context.Background(), common.GetTimestamp()+8*86400)
			require.NoError(t, err)
			assert.Zero(t, readInviteUser(t, 1).AffQuota)
			if kind == "manual" || kind == "redemption" {
				assert.Equal(t, InviteRewardPending, readInviteReward(t, user.Id).Status)
			}
			if kind == "below_minimum" || kind == "disabled" || kind == "invalid_reward" || kind == "ineligible_inviter" {
				assert.Equal(t, InviteRewardRevoked, readInviteReward(t, user.Id).Status)
			}
		})
	}
}

func TestInviteRewardSelfInvitationSignals(t *testing.T) {
	for _, tc := range []struct {
		name, ownerIP, guestIP, ownerEmail, guestEmail string
		device, login                                  bool
		revoked                                        bool
		score                                          int
	}{
		{name: "same_device", device: true, revoked: true},
		{name: "gmail_alias", ownerEmail: "first.last@gmail.com", guestEmail: "firstlast+tag@googlemail.com", revoked: true},
		{name: "shared_campus_ipv4", ownerIP: "192.0.2.1", guestIP: "192.0.2.200", score: 1},
		{name: "shared_campus_ipv6", ownerIP: "2001:db8:1234:5678::1", guestIP: "2001:db8:1234:5678::2", score: 1},
		{name: "network_and_private_domain", ownerIP: "192.0.2.1", guestIP: "192.0.2.2", ownerEmail: "a@private.example", guestEmail: "b@private.example", revoked: true, score: 2},
		{name: "latest_login_and_registration", login: true, guestIP: "192.0.2.222", score: 1},
		{name: "different_networks", ownerIP: "192.0.2.1", guestIP: "198.51.100.1"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			setupInviteRewardTest(t)
			owner, guest := insertInviteRewardPair(t)
			if tc.ownerEmail != "" {
				owner.Email, guest.Email = tc.ownerEmail, tc.guestEmail
			}
			if tc.ownerIP != "" {
				owner.RegistrationIP = tc.ownerIP
			}
			if tc.guestIP != "" {
				guest.RegistrationIP = tc.guestIP
			}
			if tc.device {
				owner.DeviceFingerprint = guest.DeviceFingerprint
			}
			require.NoError(t, DB.Save(owner).Error)
			require.NoError(t, DB.Save(guest).Error)
			if tc.login {
				require.NoError(t, DB.Create(&UserSession{SID: "recent", UserID: owner.Id, IP: "192.0.2.99"}).Error)
			}
			order := paidInviteTopUp(t, guest.Id, PaymentProviderEpay, "risk")
			_, err := RechargeEpay(order.TradeNo, "", "")
			require.NoError(t, err)
			reward := readInviteReward(t, guest.Id)
			expected := InviteRewardQualified
			if tc.revoked {
				expected = InviteRewardRevoked
				assert.Equal(t, "self_invite", reward.Reason)
			}
			assert.Equal(t, expected, reward.Status)
			assert.Equal(t, tc.score, reward.RiskScore)
			assert.Equal(t, 10, readInviteUser(t, guest.Id).Quota)
		})
	}
}

func TestInviteRewardRevocationDebtAndCaps(t *testing.T) {
	verifyInviteRewardRevocationDebt(t)
}

func verifyInviteRewardRevocationDebt(t *testing.T) {
	t.Helper()
	setupInviteRewardTest(t)
	owner, guest := insertInviteRewardPair(t)
	order := paidInviteTopUp(t, guest.Id, PaymentProviderEpay, "first")
	_, err := RechargeEpay(order.TradeNo, "", "")
	require.NoError(t, err)
	reward := readInviteReward(t, guest.Id)
	_, err = ProcessInviteRewards(context.Background(), reward.ReleaseAt)
	require.NoError(t, err)
	require.NoError(t, owner.TransferAffQuotaToQuota(80))
	require.NoError(t, RevokeInviteReward(reward.ID, "refund"))
	require.NoError(t, RevokeInviteReward(reward.ID, "refund"))
	assert.Zero(t, readInviteUser(t, owner.Id).AffQuota)
	assert.Equal(t, 80, readInviteUser(t, owner.Id).AffDebt)
	assert.Equal(t, 20, readInviteUser(t, guest.Id).AffDebt)
	assert.Equal(t, 80, readInviteUser(t, owner.Id).Quota)
	assert.Error(t, owner.TransferAffQuotaToQuota(1))
	// A top-up fully consumed by debt must still complete successfully.
	debtPayment := paidInviteTopUp(t, owner.Id, PaymentProviderEpay, "debt-offset")
	_, err = RechargeEpay(debtPayment.TradeNo, "", "")
	require.NoError(t, err)
	assert.Equal(t, 70, readInviteUser(t, owner.Id).AffDebt)
	assert.Equal(t, 80, readInviteUser(t, owner.Id).Quota)
	assert.Equal(t, common.TopUpStatusSuccess, GetTopUpByTradeNo(debtPayment.TradeNo).Status)
	guestPayment := paidInviteTopUp(t, guest.Id, PaymentProviderEpay, "second")
	_, err = RechargeEpay(guestPayment.TradeNo, "", "")
	require.NoError(t, err)
	assert.Equal(t, 10, readInviteUser(t, guest.Id).AffDebt)
	assert.Equal(t, InviteRewardRevoked, readInviteReward(t, guest.Id).Status)
	assert.Equal(t, 100, readInviteUser(t, owner.Id).AffHistoryQuota)
	newGuest := &User{Id: 3, Username: "another-invitee", Email: "another@outlook.com", Status: common.UserStatusEnabled}
	require.NoError(t, DB.Transaction(func(tx *gorm.DB) error { return newGuest.InsertWithTx(tx, owner.Id) }))
	newOrder := paidInviteTopUp(t, newGuest.Id, PaymentProviderEpay, "future-reward")
	_, err = RechargeEpay(newOrder.TradeNo, "", "")
	require.NoError(t, err)
	_, err = ProcessInviteRewards(context.Background(), readInviteReward(t, newGuest.Id).ReleaseAt)
	require.NoError(t, err)
	assert.Zero(t, readInviteUser(t, owner.Id).AffDebt)
	assert.Equal(t, 30, readInviteUser(t, owner.Id).AffQuota, "future rewards repay debt before becoming transferable")
}

func TestInviteRewardLimitsAndHoldingRevocation(t *testing.T) {
	verifyInviteRewardLimitsAndHoldingRevocation(t)
}

func verifyInviteRewardLimitsAndHoldingRevocation(t *testing.T) {
	t.Helper()
	for _, reason := range []string{"daily_limit", "lifetime_limit", "account_disabled", "order_invalidated", "registration_risk"} {
		t.Run(reason, func(t *testing.T) {
			setupInviteRewardTest(t)
			owner, guest := insertInviteRewardPair(t)
			order := paidInviteTopUp(t, guest.Id, PaymentProviderEpay, "hold")
			_, err := RechargeEpay(order.TradeNo, "", "")
			require.NoError(t, err)
			reward := readInviteReward(t, guest.Id)
			now := reward.ReleaseAt
			switch reason {
			case "daily_limit":
				operation_setting.GetInviteRewardSetting().DailyLimit = 1
				require.NoError(t, DB.Create(&InviteReward{InviterID: owner.Id, InviteeID: 999, Status: InviteRewardGranted, Quota: 100, GrantedAt: now}).Error)
			case "lifetime_limit":
				operation_setting.GetInviteRewardSetting().LifetimeQuotaLimit = 99
			case "registration_risk":
				require.NoError(t, DB.Model(owner).Update("invite_eligibility", RegistrationIneligible).Error)
				now = reward.ReleaseAt - 1
			case "account_disabled":
				require.NoError(t, DB.Model(owner).Update("status", common.UserStatusDisabled).Error)
				now = reward.ReleaseAt - 1
			case "order_invalidated":
				require.NoError(t, DB.Model(order).Update("status", common.TopUpStatusFailed).Error)
				now = reward.ReleaseAt - 1
			}
			_, err = ProcessInviteRewards(context.Background(), now)
			require.NoError(t, err)
			assert.Equal(t, InviteRewardRevoked, readInviteReward(t, guest.Id).Status)
			assert.Equal(t, reason, readInviteReward(t, guest.Id).Reason)
			assert.Zero(t, readInviteUser(t, owner.Id).AffQuota)
		})
	}
}

func TestInviteRewardConcurrentCallbacksAndRelease(t *testing.T) {
	verifyConcurrentInviteRewards(t)
}

func verifyConcurrentInviteRewards(t *testing.T) {
	t.Helper()
	setupInviteRewardTest(t)
	_, guest := insertInviteRewardPair(t)
	order := paidInviteTopUp(t, guest.Id, PaymentProviderEpay, "concurrent")
	var wg sync.WaitGroup
	errs := make(chan error, 2)
	for range 2 {
		wg.Go(func() { _, err := RechargeEpay(order.TradeNo, "", ""); errs <- err })
	}
	wg.Wait()
	for range 2 {
		require.NoError(t, <-errs)
	}
	reward := readInviteReward(t, guest.Id)
	for range 2 {
		wg.Go(func() { _, err := ProcessInviteRewards(context.Background(), reward.ReleaseAt); errs <- err })
	}
	wg.Wait()
	for range 2 {
		require.NoError(t, <-errs)
	}
	assert.Equal(t, 100, readInviteUser(t, 1).AffQuota)
	assert.Equal(t, 30, readInviteUser(t, guest.Id).Quota)
}

func TestInviteRewardCacheTracksNetCreditAndTransfers(t *testing.T) {
	setupInviteRewardTest(t)
	useUserCacheMiniRedis(t)
	owner, _ := insertInviteRewardPair(t)
	require.NoError(t, DB.Model(owner).Updates(map[string]any{"quota": 7, "aff_debt": 6}).Error)
	cachedUser := readInviteUser(t, owner.Id)
	require.NoError(t, populateUserCache(cachedUser))
	order := paidInviteTopUp(t, owner.Id, PaymentProviderEpay, "cached-debt")
	_, err := RechargeEpay(order.TradeNo, "", "")
	require.NoError(t, err)
	_, err = RechargeEpay(order.TradeNo, "", "")
	require.NoError(t, err)
	cached, err := cacheGetUserBase(owner.Id)
	require.NoError(t, err)
	assert.Equal(t, 11, cached.Quota)
	assert.Equal(t, 11, readInviteUser(t, owner.Id).Quota)
	require.NoError(t, DB.Model(owner).Updates(map[string]any{"aff_quota": 100, "aff_debt": 3}).Error)
	require.NoError(t, owner.TransferAffQuotaToQuota(97))
	cached, err = cacheGetUserBase(owner.Id)
	require.NoError(t, err)
	assert.Equal(t, 108, cached.Quota)
	assert.Zero(t, readInviteUser(t, owner.Id).AffQuota)
	assert.Zero(t, readInviteUser(t, owner.Id).AffDebt)
}

func TestInviteRewardDebtFreezeInvalidatesSessions(t *testing.T) {
	setupInviteRewardTest(t)
	useUserCacheMiniRedis(t)
	owner, guest := insertInviteRewardPair(t)
	order := paidInviteTopUp(t, guest.Id, PaymentProviderEpay, "freeze")
	_, err := RechargeEpay(order.TradeNo, "", "")
	require.NoError(t, err)
	reward := readInviteReward(t, guest.Id)
	_, err = ProcessInviteRewards(context.Background(), reward.ReleaseAt)
	require.NoError(t, err)
	require.NoError(t, owner.TransferAffQuotaToQuota(80))
	for _, userID := range []int{owner.Id, guest.Id} {
		user := readInviteUser(t, userID)
		require.NoError(t, populateUserCache(user))
		require.NoError(t, DB.Create(&UserSession{SID: fmt.Sprintf("freeze-%d", userID), UserID: userID, UserAuthVersion: user.AuthVersion, Version: 1, Status: UserSessionStatusActive, RefreshHash: strings.Repeat("f", 64), LoginMethod: "password", ExpiresAt: common.GetTimestamp() + 3600}).Error)
	}
	operation_setting.GetInviteRewardSetting().FreezeDebtThreshold = 10
	require.NoError(t, RevokeInviteReward(reward.ID, "fraud"))
	for _, userID := range []int{owner.Id, guest.Id} {
		user := readInviteUser(t, userID)
		assert.Equal(t, common.UserStatusDisabled, user.Status)
		assert.Greater(t, user.AuthVersion, int64(1))
		cached, err := cacheGetUserBase(userID)
		require.NoError(t, err)
		assert.Equal(t, common.UserStatusDisabled, cached.Status)
		var session UserSession
		require.NoError(t, DB.First(&session, "sid = ?", fmt.Sprintf("freeze-%d", userID)).Error)
		assert.Equal(t, UserSessionStatusRevoked, session.Status)
	}
}

func TestInviteRewardWalletOverflowRollsBackPaymentAndQualification(t *testing.T) {
	verifyInviteRewardWalletOverflow(t)
}

func verifyInviteRewardWalletOverflow(t *testing.T) {
	t.Helper()
	setupInviteRewardTest(t)
	_, guest := insertInviteRewardPair(t)
	require.NoError(t, DB.Model(guest).Update("quota", common.MaxWalletQuota-5).Error)
	order := paidInviteTopUp(t, guest.Id, PaymentProviderEpay, "overflow")
	_, err := RechargeEpay(order.TradeNo, "", "")
	require.ErrorIs(t, err, ErrTopUpQuotaLimitExceeded)
	assert.Equal(t, common.TopUpStatusPending, GetTopUpByTradeNo(order.TradeNo).Status)
	assert.Equal(t, InviteRewardPending, readInviteReward(t, guest.Id).Status)
	assert.Equal(t, common.MaxWalletQuota-5, readInviteUser(t, guest.Id).Quota)
}

func TestInviteRewardSettlementFailureDoesNotBlockOtherUsers(t *testing.T) {
	setupInviteRewardTest(t)
	owner, guest := insertInviteRewardPair(t)
	require.NoError(t, DB.Model(guest).Update("quota", common.MaxWalletQuota-10).Error)
	order := paidInviteTopUp(t, guest.Id, PaymentProviderEpay, "full-wallet")
	_, err := RechargeEpay(order.TradeNo, "", "")
	require.NoError(t, err)
	other := &User{Id: 3, Username: "other-invitee", Email: "other@outlook.com", Status: common.UserStatusEnabled}
	require.NoError(t, DB.Transaction(func(tx *gorm.DB) error { return other.InsertWithTx(tx, owner.Id) }))
	otherOrder := paidInviteTopUp(t, other.Id, PaymentProviderEpay, "other-wallet")
	_, err = RechargeEpay(otherOrder.TradeNo, "", "")
	require.NoError(t, err)
	_, err = ProcessInviteRewards(context.Background(), readInviteReward(t, other.Id).ReleaseAt)
	require.ErrorIs(t, err, ErrWalletQuotaLimitExceeded)
	assert.Equal(t, InviteRewardQualified, readInviteReward(t, guest.Id).Status)
	assert.Equal(t, InviteRewardGranted, readInviteReward(t, other.Id).Status)
	assert.Equal(t, 100, readInviteUser(t, owner.Id).AffQuota)
}

func TestInviteRewardContextAndSettingsValidation(t *testing.T) {
	var user User
	user.SetRegistrationContext("::ffff:192.0.2.1", strings.Repeat("界", 600), "invalid")
	assert.Equal(t, "192.0.2.1", user.RegistrationIP)
	assert.Len(t, []rune(user.RegistrationUA), 512)
	assert.Empty(t, user.DeviceFingerprint)
	for _, tc := range []struct {
		key, value string
		valid      bool
	}{
		{"hold_days", "-1", false}, {"hold_days", "3651", false}, {"hold_days", "7", true},
		{"minimum_top_up_quota", "NaN", false}, {"risk_threshold", "0", false}, {"enabled", "yes", false},
		{"lifetime_quota_limit", "9007199254740992", false}, {"daily_limit", "1.5", false}, {"freeze_debt_threshold", "0", true},
	} {
		err := operation_setting.ValidateInviteRewardOption("invite_reward_setting."+tc.key, tc.value)
		if tc.valid {
			assert.NoError(t, err)
		} else {
			assert.Error(t, err)
		}
	}
}

// Released schema from v1.0.0-rc.51 (c9c6da2786b6), the latest release at implementation.
// Fields and tags are preserved so the upgrade fixture exercises real indexes.
type releasedInviteUser struct {
	Id                   int
	Username             string         `gorm:"unique;index"`
	Password             string         `gorm:"not null"`
	DisplayName          string         `gorm:"index"`
	Role                 int            `gorm:"type:int;default:1"`
	Status               int            `gorm:"type:int;default:1"`
	Email                string         `gorm:"index"`
	GitHubId             string         `gorm:"column:github_id;index"`
	DiscordId            string         `gorm:"column:discord_id;index"`
	OidcId               string         `gorm:"column:oidc_id;index"`
	WeChatId             string         `gorm:"column:wechat_id;index"`
	TelegramId           string         `gorm:"column:telegram_id;index"`
	AccessToken          *string        `gorm:"type:char(32);column:access_token;uniqueIndex"`
	AccessTokenCreatedAt *int64         `gorm:"type:bigint;column:access_token_created_at"`
	Quota                int            `gorm:"type:int;default:0"`
	UsedQuota            int            `gorm:"type:int;default:0;column:used_quota"`
	RequestCount         int            `gorm:"type:int;default:0"`
	Group                string         `gorm:"type:varchar(64);default:'default'"`
	AffCode              string         `gorm:"type:varchar(32);column:aff_code;uniqueIndex"`
	AffCount             int            `gorm:"type:int;default:0;column:aff_count"`
	AffQuota             int            `gorm:"type:int;default:0;column:aff_quota"`
	AffHistoryQuota      int            `gorm:"type:int;default:0;column:aff_history"`
	InviterId            int            `gorm:"type:int;column:inviter_id;index"`
	DeletedAt            gorm.DeletedAt `gorm:"index"`
	LinuxDOId            string         `gorm:"column:linux_do_id;index"`
	Setting              string         `gorm:"type:text;column:setting"`
	Remark               string         `gorm:"type:varchar(255)"`
	StripeCustomer       string         `gorm:"type:varchar(64);column:stripe_customer;index"`
	CreatedAt            int64          `gorm:"autoCreateTime;column:created_at"`
	LastLoginAt          int64          `gorm:"default:0;column:last_login_at"`
	AuthVersion          int64          `gorm:"type:bigint;not null;default:1;column:auth_version"`
}

func (releasedInviteUser) TableName() string { return "users" }

func verifyRegistrationAbuseStorage(t *testing.T) {
	t.Helper()
	setupInviteRewardTest(t)
	owner, guest := insertInviteRewardPair(t)
	assert.Equal(t, RegistrationEmailHash("first.last+tag@gmail.com"), RegistrationEmailHash("firstlast@googlemail.com"))
	assert.NotEqual(t, RegistrationEmailHash("a@example.com"), RegistrationEmailHash("a+b@example.com"))
	for _, tc := range []struct{ kind, value, normalized string }{
		{"fingerprint", strings.Repeat("A", 64), strings.Repeat("a", 64)},
		{"ip_prefix", "192.0.2.123/24", "192.0.2.0/24"},
		{"ip_prefix", "2001:db8::1234/64", "2001:db8::/64"},
		{"email_domain", "EXAMPLE.COM.", "example.com"},
	} {
		actual, err := NormalizeRegistrationBlock(tc.kind, tc.value)
		require.NoError(t, err)
		assert.Equal(t, tc.normalized, actual)
	}
	for _, tc := range []struct{ kind, value string }{{"fingerprint", "bad"}, {"ip_prefix", "not-ip"}, {"email_domain", "https://example.com"}} {
		_, err := NormalizeRegistrationBlock(tc.kind, tc.value)
		assert.Error(t, err)
	}
	event := NewRegistrationAbuseEvent("register", "192.0.2.25", "Mozilla/5.0", "guest@example.com", strings.Repeat("a", 64))
	event.Reason, event.Outcome = "honeypot", "rejected"
	for range 2 {
		copy := event
		require.NoError(t, DB.Create(&copy).Error)
	}
	require.NoError(t, RecordRegistrationCandidate(event, 2))
	var candidate RegistrationAbuseBlock
	require.NoError(t, DB.Where("kind = ?", "ip_prefix").First(&candidate).Error)
	assert.Equal(t, "candidate", candidate.State)
	blocked, err := IsRegistrationBlocked(event)
	require.NoError(t, err)
	assert.False(t, blocked)
	require.NoError(t, DB.Model(&candidate).Update("state", "blocked").Error)
	require.NoError(t, RecordRegistrationCandidate(event, 2))
	blocked, err = IsRegistrationBlocked(event)
	require.NoError(t, err)
	assert.True(t, blocked)
	require.NoError(t, DB.Model(&candidate).Update("state", "removed").Error)
	blocked, err = IsRegistrationBlocked(event)
	require.NoError(t, err)
	assert.False(t, blocked)
	var reward InviteReward
	require.NoError(t, DB.Where("invitee_id = ?", guest.Id).First(&reward).Error)
	page := &common.PageInfo{} // List calls also exercise portable filtered counts.
	_, count, err := ListInviteRewards(RegistrationAbuseFilter{InviterID: owner.Id, Fingerprint: guest.DeviceFingerprint}, page)
	require.NoError(t, err)
	assert.EqualValues(t, 1, count)
	require.NoError(t, BanInviteRewardUsers([]int{reward.ID}))
	assert.Equal(t, common.UserStatusDisabled, readInviteUser(t, guest.Id).Status)
	assert.Equal(t, RegistrationIneligible, readInviteUser(t, guest.Id).InviteEligibility)
	assert.Equal(t, InviteRewardRevoked, readInviteReward(t, guest.Id).Status)
	require.NoError(t, DB.Model(&User{}).Where("id = ?", guest.Id).Update("role", common.RoleAdminUser).Error)
	assert.Error(t, BanInviteRewardUsers([]int{reward.ID}), "administrative accounts cannot be banned through invite selection")
	old := RegistrationAbuseEvent{Action: "verification", Outcome: "sent", CreatedAt: common.GetTimestamp() - 86400*60}
	require.NoError(t, DB.Create(&old).Error)
	require.NoError(t, CleanupRegistrationAbuseEvents(context.Background(), common.GetTimestamp()-86400*30))
	var retained int64
	require.NoError(t, DB.Model(&RegistrationAbuseEvent{}).Where("id = ?", old.ID).Count(&retained).Error)
	assert.Zero(t, retained)
}

func TestRegistrationAbuseStorage(t *testing.T) { verifyRegistrationAbuseStorage(t) }

func verifyRegistrationAliasEligibility(t *testing.T) {
	t.Helper()
	setupInviteRewardTest(t)
	previous := *operation_setting.GetRegistrationAbuseSetting()
	cfg := operation_setting.GetRegistrationAbuseSetting()
	cfg.Enabled, cfg.NormalizeEmailAliases = true, true
	t.Cleanup(func() { *cfg = previous })
	users := []User{{Username: "alias-one", Email: "first.last+one@gmail.com", InviteEligibility: RegistrationEligible}, {Username: "alias-two", Email: "firstlast+two@googlemail.com", InviteEligibility: RegistrationEligible}}
	results := make([]error, 2)
	var wg sync.WaitGroup
	for i := range users {
		wg.Go(func() { results[i] = DB.Transaction(func(tx *gorm.DB) error { return users[i].InsertWithTx(tx, 0) }) })
	}
	wg.Wait()
	for i, err := range results {
		if err != nil {
			// SQLite single-writer conflicts and MySQL gap-lock deadlocks may
			// abort one creation; retry after both original transactions finish.
			users[i].Id = 0
			require.NoError(t, DB.Transaction(func(tx *gorm.DB) error { return users[i].InsertWithTx(tx, 0) }))
		}
	}
	var eligible int64
	require.NoError(t, DB.Model(&User{}).Where("invite_eligibility = ?", RegistrationEligible).Count(&eligible).Error)
	assert.EqualValues(t, 1, eligible, "concurrent Gmail aliases must not both earn invitation rewards")
	var rows []User
	require.NoError(t, DB.Find(&rows).Error)
	require.Len(t, rows, 2)
	assert.Equal(t, rows[0].RegistrationEmailHash, rows[1].RegistrationEmailHash)
}

func TestRegistrationAliasEligibility(t *testing.T) { verifyRegistrationAliasEligibility(t) }

func TestInviteRewardDatabaseMatrix(t *testing.T) {
	for _, dialect := range []string{"sqlite", "mysql", "postgres"} {
		t.Run(dialect, func(t *testing.T) {
			dsn := "local"
			if dialect == "mysql" {
				dsn = os.Getenv("TEST_MYSQL_DSN")
			}
			if dialect == "postgres" {
				dsn = os.Getenv("TEST_POSTGRES_DSN")
			}
			if dsn == "" {
				t.Skip("test database DSN is not configured")
			}
			oldDB, oldLogDB, oldPath := DB, LOG_DB, common.SQLitePath
			oldMainType, oldLogType := common.MainDatabaseType(), common.LogDatabaseType()
			common.SQLitePath = filepath.Join(t.TempDir(), "invitations.db")
			t.Setenv("INVITE_REWARD_TEST_DSN", dsn)
			db, dbType, err := chooseDB("INVITE_REWARD_TEST_DSN", false)
			require.NoError(t, err)
			DB, LOG_DB = db, db
			common.SetDatabaseTypes(dbType, dbType)
			initCol()
			sqlDB, err := db.DB()
			require.NoError(t, err)
			if dialect == "sqlite" {
				sqlDB.SetMaxOpenConns(1)
			}
			t.Cleanup(func() {
				_ = sqlDB.Close()
				DB, LOG_DB, common.SQLitePath = oldDB, oldLogDB, oldPath
				common.SetDatabaseTypes(oldMainType, oldLogType)
				initCol()
			})
			var version string
			query := "SELECT version()"
			if dialect == "sqlite" {
				query = "SELECT sqlite_version()"
			}
			require.NoError(t, db.Raw(query).Scan(&version).Error)
			t.Logf("database version: %s", version)
			for _, upgrade := range []bool{false, true} {
				t.Run(fmt.Sprintf("upgrade_%t", upgrade), func(t *testing.T) {
					require.NoError(t, db.Migrator().DropTable(&User{}, &InviteReward{}, &TopUp{}, &UserSession{}))
					if upgrade {
						require.NoError(t, db.AutoMigrate(&releasedInviteUser{}, &TopUp{}))
						require.NoError(t, db.Create(&releasedInviteUser{Id: 50, Username: "legacy", AffCode: "legacy", Quota: 123, AffQuota: 45, AffHistoryQuota: 67, InviterId: 51}).Error)
					}
					require.NoError(t, migrateDB())
					recorder := &migrationSQLRecorder{}
					require.NoError(t, db.Session(&gorm.Session{Logger: recorder}).AutoMigrate(&User{}, &InviteReward{}, &TopUp{}, &RegistrationAbuseEvent{}, &RegistrationAbuseBlock{}, &RegistrationMailboxLock{}))
					assert.Empty(t, recorder.schemaMutations(), "second startup must not alter the invitation schema")
					require.NoError(t, migrateDB())
					if upgrade {
						legacy := readInviteUser(t, 50)
						assert.Equal(t, 123, legacy.Quota)
						assert.Equal(t, 45, legacy.AffQuota)
						assert.Equal(t, 67, legacy.AffHistoryQuota)
						assert.Zero(t, legacy.AffDebt)
						var count int64
						require.NoError(t, db.Model(&InviteReward{}).Count(&count).Error)
						assert.Zero(t, count, "legacy users must not receive retroactive rewards")
					}
					assert.True(t, db.Migrator().HasIndex(&User{}, "idx_users_aff_code"))
					t.Run("concurrent_callbacks", func(t *testing.T) {
						verifyConcurrentInviteRewards(t)
						// The unique invitee contract survives both fresh and upgrade migrations.
						assert.Error(t, db.Create(&InviteReward{InviterID: 1, InviteeID: 2, Status: InviteRewardPending}).Error)
						require.NoError(t, RevokeInviteReward(readInviteReward(t, 2).ID, "refund"))
						assert.Zero(t, readInviteUser(t, 1).AffQuota)
					})
					t.Run("revocation_debt", verifyInviteRewardRevocationDebt)
					t.Run("reward_limits", verifyInviteRewardLimitsAndHoldingRevocation)
					t.Run("wallet_overflow", verifyInviteRewardWalletOverflow)
					t.Run("registration_abuse", verifyRegistrationAbuseStorage)
					t.Run("alias_eligibility", verifyRegistrationAliasEligibility)
				})
			}
		})
	}
}
