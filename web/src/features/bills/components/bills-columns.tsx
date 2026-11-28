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
import { Link } from '@tanstack/react-router'
import type { ColumnDef } from '@tanstack/react-table'
import { useTranslation } from 'react-i18next'

import { CopyButton } from '@/components/copy-button'
import { StatusBadge } from '@/components/status-badge'
import { TableId } from '@/components/table-id'
import { toIntlLocale } from '@/i18n/languages'
import { formatBillingCurrencyFromUSD } from '@/lib/currency'
import { formatQuota, formatTimestampToDate } from '@/lib/format'

import {
  getBillDetailsLabel,
  getBillKindLabel,
  getBillKindVariant,
  getBillStatusConfig,
} from '../lib/bill'
import { BILL_STATUS, type BillItem } from '../types'

export function useBillsColumns(showUser: boolean): ColumnDef<BillItem>[] {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)

  const columns: ColumnDef<BillItem>[] = [
    {
      accessorKey: 'trade_no',
      header: t('Bill No.'),
      meta: { mobileTitle: true },
      enableSorting: false,
      cell: ({ row }) => (
        <div className='flex min-w-0 items-center gap-1'>
          <Link
            to='/bills/$billId'
            params={{ billId: row.original.trade_no }}
            className='text-primary truncate font-mono text-sm hover:underline'
          >
            {row.original.trade_no}
          </Link>
          <CopyButton
            value={row.original.trade_no}
            className='size-6'
            iconClassName='size-3'
          />
        </div>
      ),
      size: 300,
    },
    {
      accessorKey: 'kind',
      header: t('Bill Type'),
      meta: { mobileBadge: true },
      enableSorting: false,
      cell: ({ row }) => (
        <StatusBadge
          label={getBillKindLabel(row.original.kind, t)}
          variant={getBillKindVariant(row.original.kind)}
          copyable={false}
          className='-ml-1.5'
        />
      ),
      size: 140,
    },
    {
      id: 'details',
      header: t('Details'),
      enableSorting: false,
      cell: ({ row }) => {
        const description = getBillDetailsLabel(row.original, t)
        if (!description) {
          return <span className='text-muted-foreground text-sm'>-</span>
        }
        return <span className='truncate text-sm'>{description}</span>
      },
      size: 180,
    },
    {
      accessorKey: 'money',
      header: t('Amount'),
      meta: { mobileHidden: true },
      enableSorting: false,
      cell: ({ row }) => (
        <span className='text-sm font-medium'>
          {formatBillingCurrencyFromUSD(row.original.money, { locale })}
        </span>
      ),
      size: 120,
    },
    {
      accessorKey: 'credit_quota',
      header: t('Credited quota'),
      meta: { mobileHidden: true },
      enableSorting: false,
      cell: ({ row }) =>
        row.original.credit_quota > 0 &&
        row.original.status === BILL_STATUS.SUCCESS ? (
          <span className='text-sm font-medium'>
            {formatQuota(row.original.credit_quota)}
          </span>
        ) : (
          <span className='text-muted-foreground text-sm'>-</span>
        ),
      size: 120,
    },
    {
      accessorKey: 'status',
      header: t('Status'),
      meta: { mobileBadge: true },
      enableSorting: false,
      cell: ({ row }) => {
        const config = getBillStatusConfig(row.original.status)
        return (
          <StatusBadge
            label={t(config.labelKey)}
            variant={config.variant}
            copyable={false}
            className='-ml-1.5'
          />
        )
      },
      size: 120,
    },
    {
      accessorKey: 'create_time',
      header: t('Created at'),
      meta: { mobileHidden: true },
      enableSorting: false,
      cell: ({ row }) => (
        <span className='text-muted-foreground font-mono text-sm'>
          {formatTimestampToDate(row.original.create_time)}
        </span>
      ),
      size: 180,
    },
  ]

  if (showUser) {
    columns.push({
      accessorKey: 'user_id',
      header: t('User ID'),
      meta: { mobileHidden: true },
      enableSorting: false,
      cell: ({ row }) =>
        row.original.user_id > 0 ? (
          <TableId value={row.original.user_id} />
        ) : (
          <span className='text-muted-foreground text-sm'>-</span>
        ),
      size: 100,
    })
  }

  return columns
}
