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
import { Link } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'

import { ArcoCard } from '@/components/arco'
import { buttonVariants } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { Separator } from '@/components/ui/separator'
import { toIntlLocale } from '@/i18n/languages'
import {
  formatDateStr,
  formatNumber,
  formatQuota,
  formatTimestampToDate,
} from '@/lib/format'

import { teamUsageSummaryQuery } from '../queries'
import type { TeamSelfData } from '../types'
import { TeamUsageSummary } from './team-usage-summary'

const linkClassName = buttonVariants({
  variant: 'outline',
  size: 'sm',
  className: 'h-auto min-h-7 whitespace-normal',
})
const cardHeaderClassName =
  'h-auto min-h-11 flex-wrap gap-y-1 py-2 [&_h3]:whitespace-normal'

export function TeamOverview(props: {
  self: TeamSelfData
  canViewTeamUsage: boolean
}) {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const { member, seat, subscription, quota } = props.self
  const usage = useQuery({
    ...teamUsageSummaryQuery(props.self),
    enabled: props.canViewTeamUsage,
  })
  const seats =
    !usage.isError && props.canViewTeamUsage ? usage.data?.seats : null
  const seatCounts = seats && [
    { label: t('Active'), count: seats.active ?? 0 },
    { label: t('Available'), count: seats.available ?? 0 },
    { label: t('Invited'), count: seats.invited ?? 0 },
    { label: t('Locked'), count: seats.locked ?? 0 },
  ]

  const sharedPool = quota?.pool_cycle_granted != null
  const baseTotal =
    (sharedPool ? quota.pool_cycle_granted : seat?.cycle_granted) ?? 0
  const baseUsed = (sharedPool ? quota.pool_cycle_used : seat?.cycle_used) ?? 0
  const addonBalance =
    (sharedPool ? quota.pool_addon_balance : seat?.addon_balance) ?? 0
  const percent =
    baseTotal > 0 ? Math.min(100, Math.round((baseUsed / baseTotal) * 100)) : 0

  return (
    <div className='grid min-w-0 gap-4 xl:grid-cols-2'>
      <ArcoCard
        title={t('Quota')}
        headerClassName={cardHeaderClassName}
        extra={
          <Link
            className={linkClassName}
            to='/team/$section'
            params={{ section: 'usage' }}
          >
            {t('View usage')}
          </Link>
        }
        bodyClassName='gap-3'
      >
        <p className='text-muted-foreground text-sm'>
          {sharedPool ? t('Shared quota pool') : t('Independent seat quota')}
        </p>
        <dl className='grid grid-cols-2 gap-3 text-sm'>
          <div className='min-w-0'>
            <dt className='text-muted-foreground'>
              {t('Base used')} / {t('Base total')}
            </dt>
            <dd className='font-semibold [overflow-wrap:anywhere] tabular-nums'>
              <span className='text-2xl'>{formatQuota(baseUsed)}</span>
              <span className='text-muted-foreground text-base font-medium'>
                {' '}
                / {formatQuota(baseTotal)}
              </span>
            </dd>
          </div>
          <div className='min-w-0'>
            <dt className='text-muted-foreground'>{t('Add-on balance')}</dt>
            <dd className='text-2xl font-semibold [overflow-wrap:anywhere] tabular-nums'>
              {formatQuota(addonBalance)}
            </dd>
          </div>
        </dl>
        <Progress value={percent} aria-label={t('Base used')} />
        {subscription &&
          subscription.cycle_start > 0 &&
          subscription.cycle_end > 0 && (
            <p className='text-muted-foreground text-xs tabular-nums'>
              {t('Cycle')} ·{' '}
              {formatDateStr(new Date(subscription.cycle_start * 1000))} –{' '}
              {formatDateStr(new Date(subscription.cycle_end * 1000))}
            </p>
          )}
      </ArcoCard>
      <ArcoCard
        title={t('Subscription')}
        headerClassName={cardHeaderClassName}
        extra={
          <Link
            className={linkClassName}
            to='/team/$section'
            params={{ section: 'billing' }}
          >
            {t('View billing')}
          </Link>
        }
      >
        {subscription ? (
          <dl className='flex flex-wrap gap-x-8 gap-y-3 text-sm'>
            <div>
              <dt className='text-muted-foreground'>
                {t('Subscription ends')}
              </dt>
              <dd className='text-xl font-semibold tabular-nums'>
                {formatTimestampToDate(subscription.end_time)}
              </dd>
            </div>
            <div>
              <dt className='text-muted-foreground'>{t('Seats')}</dt>
              <dd className='font-medium tabular-nums'>
                {formatNumber(subscription.seat_count, locale)}
              </dd>
            </div>
          </dl>
        ) : (
          <p className='text-muted-foreground text-sm'>
            {t('No active subscription')}
          </p>
        )}
      </ArcoCard>
      <ArcoCard
        title={t('Members & Seats')}
        headerClassName={cardHeaderClassName}
        extra={
          <Link
            className={linkClassName}
            to='/team/$section'
            params={{ section: 'members' }}
          >
            {t('View members')}
          </Link>
        }
        bodyClassName='gap-3'
      >
        <h4 className='text-sm font-medium'>{t('My membership')}</h4>
        <dl className='grid grid-cols-2 gap-3 text-sm sm:grid-cols-3'>
          <div>
            <dt className='text-muted-foreground'>{t('Role')}</dt>
            <dd>{member ? t(member.role.toUpperCase()) : '—'}</dd>
          </div>
          <div>
            <dt className='text-muted-foreground'>{t('Status')}</dt>
            <dd>
              {member
                ? t(member.status.toUpperCase().replaceAll('_', ' '))
                : '—'}
            </dd>
          </div>
          <div>
            <dt className='text-muted-foreground'>{t('My seat')}</dt>
            <dd className='tabular-nums'>
              {seat
                ? `#${formatNumber(seat.seat_index, locale)}`
                : t('No seat assigned')}
            </dd>
          </div>
        </dl>
        {seatCounts && (
          <>
            <Separator />
            <h4 className='text-sm font-medium'>{t('Seats')}</h4>
            <dl className='grid grid-cols-2 gap-3 text-sm sm:grid-cols-4'>
              {seatCounts.map(({ label, count }) => (
                <div key={label}>
                  <dt className='text-muted-foreground'>{label}</dt>
                  <dd className='font-medium tabular-nums'>
                    {formatNumber(count, locale)}
                  </dd>
                </div>
              ))}
            </dl>
          </>
        )}
      </ArcoCard>
      <TeamUsageSummary
        self={props.self}
        canViewTeamUsage={props.canViewTeamUsage}
        action={
          <Link
            className={linkClassName}
            to='/team/$section'
            params={{ section: 'usage' }}
          >
            {t('View usage details')}
          </Link>
        }
      />
    </div>
  )
}
