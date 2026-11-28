/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'

export function useAbuseLabels() {
  const { t } = useTranslation()
  return useMemo(
    () =>
      ({
        custom_rule: t('Custom rules'),
        custom_rule_deny: t('Custom rules'),
        monitor: t('Observe only'),
        enforce: t('Enforce rules'),
        pending: t('Pending'),
        qualified: t('Holding period'),
        granted: t('Granted'),
        revoked: t('Revoked'),
        registered: t('Registered'),
        failed: t('Failed'),
        rejected: t('Rejected'),
        challenged: t('Security check required'),
        sent: t('Sent'),
        blocked: t('Blocked'),
        candidate: t('Needs review'),
        removed: t('Removed'),
        fingerprint: t('Device fingerprint'),
        ip_prefix: t('IP subnet'),
        email_domain: t('Email domain'),
        register: t('Registration'),
        oauth_register: t('OAuth registration'),
        verification: t('Email verification'),
        reward_pending: t('Invitation recorded'),
        reward_qualified: t('Holding period'),
        reward_granted: t('Granted'),
        reward_revoked: t('Revoked'),
        honeypot: t('Honeypot'),
        blacklist: t('Blacklist match'),
        disposable_email: t('Disposable email address'),
        rate_limit: t('Rate limit reached'),
        unavailable: t('Service unavailable'),
        turnstile: t('Security check required'),
        risk_signals: t('Risk signals'),
        registration_risk: t('Registration risk'),
        self_invite: t('Self-referral'),
        daily_limit: t('Daily reward limit'),
        lifetime_limit: t('Lifetime reward limit'),
        disabled: t('Disabled'),
        account_disabled: t('Account disabled'),
        account_deleted: t('Account deleted'),
        order_invalidated: t('Order invalidated'),
        below_minimum: t('Below minimum top-up'),
        not_paid: t('Payment not verified'),
        invalid_reward: t('Invalid reward configuration'),
        admin: t('Administrator decision'),
        fraud: t('Fraud'),
        refund: t('Refund'),
        abuse_alert: t('Registration abuse alerts'),
        threshold: t('Alert threshold reached'),
      }) as Record<string, string>,
    [t]
  )
}
