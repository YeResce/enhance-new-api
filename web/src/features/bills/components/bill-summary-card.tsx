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
import { Receipt } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { CopyButton } from '@/components/copy-button'
import { StatusBadge } from '@/components/status-badge'
import { TitledCard } from '@/components/ui/titled-card'
import { toIntlLocale } from '@/i18n/languages'
import { formatBillingCurrencyFromUSD } from '@/lib/currency'
import { formatQuota, formatTimestampToDate } from '@/lib/format'

import {
  getBillKindLabel,
  getBillKindVariant,
  getBillPaymentMethodLabel,
  getBillStatusConfig,
  getBillTeamActionLabel,
} from '../lib/bill'
import { BILL_KIND, BILL_STATUS, type BillDetail } from '../types'

interface BillSummaryCardProps {
  bill: BillDetail
}

type SummaryRow = {
  label: string
  value: ReactNode
}

export function BillSummaryCard(props: BillSummaryCardProps) {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const bill = props.bill
  const statusConfig = getBillStatusConfig(bill.status)

  const rows: SummaryRow[] = [
    {
      label: t('Bill No.'),
      value: (
        <span className='flex min-w-0 items-center gap-1'>
          <span className='truncate font-mono text-sm'>{bill.trade_no}</span>
          <CopyButton
            value={bill.trade_no}
            className='size-6'
            iconClassName='size-3'
          />
        </span>
      ),
    },
    {
      label: t('Bill Type'),
      value: (
        <StatusBadge
          label={getBillKindLabel(bill.kind, t)}
          variant={getBillKindVariant(bill.kind)}
          copyable={false}
          className='-ml-1.5'
        />
      ),
    },
    {
      label: t('Status'),
      value: (
        <StatusBadge
          label={t(statusConfig.labelKey)}
          variant={statusConfig.variant}
          copyable={false}
          className='-ml-1.5'
        />
      ),
    },
    {
      label: t('Amount'),
      value: (
        <span className='font-semibold'>
          {formatBillingCurrencyFromUSD(bill.money, { locale })}
        </span>
      ),
    },
  ]

  const isBalanceCredit =
    bill.kind === BILL_KIND.WALLET_TOPUP || bill.kind === BILL_KIND.REDEMPTION
  if (
    isBalanceCredit &&
    bill.status === BILL_STATUS.SUCCESS &&
    bill.credit_quota > 0
  ) {
    rows.push({
      label: t('Credited quota'),
      value: (
        <span className='font-semibold'>{formatQuota(bill.credit_quota)}</span>
      ),
    })
  }

  if (bill.kind === BILL_KIND.REDEMPTION && bill.redemption_code_id) {
    rows.push({
      label: t('Redemption Code'),
      value: (
        <span className='text-sm'>
          {bill.redemption_code_name || '-'} #{bill.redemption_code_id}
        </span>
      ),
    })
  }

  if (bill.kind === BILL_KIND.TEAM) {
    rows.push({
      label: t('Team'),
      value: (
        <span className='text-sm'>
          {bill.team_name || (bill.team_id ? `#${bill.team_id}` : '-')}
        </span>
      ),
    })
    if (bill.team_action) {
      rows.push({
        label: t('Kind'),
        value: (
          <span className='text-sm'>
            {getBillTeamActionLabel(bill.team_action, t)}
          </span>
        ),
      })
    }
    if (bill.seats) {
      rows.push({
        label: t('Seats'),
        value: <span className='font-mono text-sm'>{bill.seats}</span>,
      })
    }
    if (bill.team_plan_name) {
      rows.push({
        label: t('Team plan'),
        value: <span className='text-sm'>{bill.team_plan_name}</span>,
      })
    }
    if (bill.team_pack_name) {
      rows.push({
        label: t('Add-on pack'),
        value: <span className='text-sm'>{bill.team_pack_name}</span>,
      })
    }
  }

  rows.push(
    {
      label: t('Payment Method'),
      value: (
        <span className='text-sm'>
          {getBillPaymentMethodLabel(
            bill.payment_method,
            bill.payment_provider,
            t
          )}
        </span>
      ),
    },
    {
      label: t('Created at'),
      value: (
        <span className='font-mono text-sm'>
          {formatTimestampToDate(bill.create_time)}
        </span>
      ),
    }
  )

  if (bill.complete_time > 0) {
    rows.push({
      label: t('Completed at'),
      value: (
        <span className='font-mono text-sm'>
          {formatTimestampToDate(bill.complete_time)}
        </span>
      ),
    })
  }

  return (
    <TitledCard
      title={t('Bill Details')}
      icon={<Receipt className='size-4' />}
      iconTone='info'
      disableHoverEffect
    >
      <dl className='grid gap-3 sm:grid-cols-2'>
        {rows.map((row) => (
          <div key={row.label} className='min-w-0 space-y-1'>
            <dt className='text-muted-foreground text-xs'>{row.label}</dt>
            <dd className='min-w-0'>{row.value}</dd>
          </div>
        ))}
      </dl>
    </TitledCard>
  )
}
