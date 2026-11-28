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
import { Crown } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { GroupBadge } from '@/components/group-badge'
import { TitledCard } from '@/components/ui/titled-card'
import { formatDuration, formatResetPeriod } from '@/features/subscriptions/lib'
import type { SubscriptionPlan } from '@/features/subscriptions/types'
import { toIntlLocale } from '@/i18n/languages'
import { formatBillingCurrencyFromUSD } from '@/lib/currency'
import { formatQuota } from '@/lib/format'

interface BillPlanCardProps {
  plan: SubscriptionPlan
}

type PlanRow = {
  label: string
  value: ReactNode
}

export function BillPlanCard(props: BillPlanCardProps) {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const plan = props.plan
  const resetPeriod = formatResetPeriod(plan, t)

  const rows: PlanRow[] = [
    {
      label: t('Validity Period'),
      value: formatDuration(plan, t),
    },
    ...(resetPeriod !== t('No Reset')
      ? [{ label: t('Reset Period'), value: resetPeriod }]
      : []),
    {
      label: t('Plan Quota'),
      value:
        plan.total_amount > 0 ? formatQuota(plan.total_amount) : t('Unlimited'),
    },
    ...(plan.upgrade_group
      ? [
          {
            label: t('Upgrade Group'),
            value: <GroupBadge group={plan.upgrade_group} />,
          },
        ]
      : []),
    {
      label: t('Amount Due'),
      value: (
        <span className='text-primary font-semibold'>
          {formatBillingCurrencyFromUSD(plan.price_amount, { locale })}
        </span>
      ),
    },
  ]

  return (
    <TitledCard
      title={plan.title || t('Subscription')}
      description={plan.subtitle || t('Subscription')}
      icon={<Crown className='size-4' />}
      iconTone='warning'
      disableHoverEffect
    >
      <dl className='grid gap-3 sm:grid-cols-2'>
        {rows.map((row) => (
          <div key={row.label} className='min-w-0 space-y-1'>
            <dt className='text-muted-foreground text-xs'>{row.label}</dt>
            <dd className='text-sm'>{row.value}</dd>
          </div>
        ))}
      </dl>
    </TitledCard>
  )
}
