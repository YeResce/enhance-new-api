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
import { useQuery } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { ArcoCard } from '@/components/arco'
import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { Skeleton } from '@/components/ui/skeleton'
import { toIntlLocale } from '@/i18n/languages'
import { formatNumber } from '@/lib/format'

import { teamUsageSummaryQuery } from '../queries'
import type { TeamSelfData } from '../types'

export function TeamUsageSummary(props: {
  self: TeamSelfData
  canViewTeamUsage: boolean
  action?: ReactNode
}) {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const usage = useQuery(teamUsageSummaryQuery(props.self))
  const summary = usage.data?.summary

  return (
    <ArcoCard
      title={props.canViewTeamUsage ? t('Team usage') : t('My usage')}
      extra={props.action}
      headerClassName='h-auto min-h-11 flex-wrap gap-y-1 py-2 [&_h3]:whitespace-normal'
    >
      {usage.isPending && <Skeleton className='h-14 w-full' />}
      {usage.isError && (
        <ErrorState className='min-h-0' onRetry={() => void usage.refetch()} />
      )}
      {usage.isSuccess && !summary && <EmptyState className='py-6' />}
      {!usage.isError && summary && (
        <dl className='grid grid-cols-2 gap-3'>
          <div className='min-w-0'>
            <dt className='text-muted-foreground text-sm'>{t('Requests')}</dt>
            <dd className='text-2xl font-semibold [overflow-wrap:anywhere] tabular-nums'>
              {formatNumber(summary.requests, locale)}
            </dd>
          </div>
          <div className='min-w-0'>
            <dt className='text-muted-foreground text-sm'>
              {t('Total Tokens')}
            </dt>
            <dd className='text-2xl font-semibold [overflow-wrap:anywhere] tabular-nums'>
              {formatNumber(summary.total_tokens, locale)}
            </dd>
          </div>
        </dl>
      )}
    </ArcoCard>
  )
}
