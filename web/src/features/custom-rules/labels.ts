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

import type { Action, Condition, FieldName } from './types'

export function useRuleLabels() {
  const { t } = useTranslation()
  return useMemo(
    () => ({
      fields: {
        ip: t('IP address'),
        ip_prefix: t('IP subnet'),
        user_agent: t('User agent'),
        email_domain: t('Email domain'),
        fingerprint: t('Device fingerprint'),
        fingerprint_present: t('Device fingerprint is present'),
        device_seen: t('Device was used before'),
        mailbox_registered: t('Mailbox is already registered'),
        honeypot_filled: t('Honeypot is filled'),
        subnet_registrations_1h: t('Subnet registrations in the last hour'),
        verification_age_seconds: t('Seconds since verification email'),
        builtin_score: t('Built-in risk score'),
      } satisfies Record<FieldName, string>,
      scopes: {
        register: t('Registration'),
        verification: t('Email verification'),
        oauth_register: t('OAuth registration'),
      },
      operators: {
        eq: '=',
        neq: '≠',
        gt: '>',
        gte: '≥',
        lt: '<',
        lte: '≤',
        contains: t('Contains'),
        prefix: t('Starts with'),
        suffix: t('Ends with'),
        regex: t('Matches regular expression'),
        in_cidr: t('Belongs to subnet'),
      },
      actions: {
        reject: t('Reject request'),
        challenge: t('Require security verification'),
        deny_invitation: t('Disable invitation eligibility'),
        score: t('Add risk points'),
      },
      all: t('All conditions'),
      any: t('Any condition'),
      not: t('Not'),
      yes: t('Yes'),
      no: t('No'),
    }),
    [t]
  )
}
export type RuleLabels = ReturnType<typeof useRuleLabels>
export function describeCondition(
  condition: Condition,
  labels: RuleLabels
): string {
  if (condition.kind !== 'compare') {
    return `${labels[condition.kind]} (${condition.children.map((child) => describeCondition(child, labels)).join('; ')})`
  }
  let value = String(condition.value)
  if (typeof condition.value === 'boolean') {
    value = condition.value ? labels.yes : labels.no
  }
  return `${labels.fields[condition.field]} ${labels.operators[condition.op]} ${value}`
}
export function describeActions(actions: Action[], labels: RuleLabels): string {
  return actions
    .map((action) =>
      action.kind === 'score'
        ? `${labels.actions.score} (+${action.score})`
        : labels.actions[action.kind]
    )
    .join('; ')
}
