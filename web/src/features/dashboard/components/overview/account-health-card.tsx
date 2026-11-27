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
import { ArrowRight, Timer, Wallet } from 'lucide-react'
import { useMemo, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { ArcoCard, ArcoTag } from '@/components/arco'
import { Button } from '@/components/ui/button'
import { IconBadge } from '@/components/ui/icon-badge'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import { useUsageTrend } from '@/features/dashboard/hooks/use-usage-trend'
import {
  describeRunway,
  getHealthState,
  getRunwayDays,
} from '@/features/dashboard/lib/usage-series'
import { toIntlLocale } from '@/i18n/languages'
import { formatNumber, formatQuota } from '@/lib/format'
import { useAuthStore } from '@/stores/auth-store'

/**
 * Account health rail: how much credit is left, how fast it is burning, and
 * how many days that buys at the recent rate.
 */
export function AccountHealthCard() {
  const { t, i18n } = useTranslation()
  const user = useAuthStore((state) => state.auth.user)
  const trend = useUsageTrend(12)
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)

  const remainQuota = Number(user?.quota ?? 0)
  const usedQuota = Number(user?.used_quota ?? 0)
  const totalQuota = remainQuota + usedQuota
  const usedPercent =
    totalQuota > 0 ? Math.min(100, (usedQuota / totalQuota) * 100) : 0

  const health = getHealthState(
    remainQuota,
    trend.failed ? 0 : trend.recentUsage
  )
  const runwayDays = trend.failed
    ? null
    : getRunwayDays(remainQuota, trend.recentUsage)

  const runwayDisplay = useMemo(
    () =>
      trend.failed ? '—' : describeRunway(runwayDays, remainQuota, t, locale),
    [locale, remainQuota, runwayDays, t, trend.failed]
  )

  let last24hUsage: ReactNode
  let runwayValue: ReactNode
  if (trend.loading) {
    last24hUsage = <Skeleton className='h-5 w-16' />
    runwayValue = <Skeleton className='h-5 w-16' />
  } else {
    last24hUsage = trend.failed ? '—' : formatQuota(trend.recentUsage)
    runwayValue = runwayDisplay
  }

  return (
    <ArcoCard
      title={t('Account health')}
      description={t('Balance, burn rate and runway')}
      icon={
        <IconBadge tone='success' size='sm'>
          <Wallet />
        </IconBadge>
      }
      extra={
        <ArcoTag tone={health.tone} dot>
          {t(health.labelKey)}
        </ArcoTag>
      }
      bodyClassName='gap-4'
    >
      <div className='flex flex-col gap-1'>
        <span className='text-muted-foreground text-xs font-medium'>
          {t('Credit remaining')}
        </span>
        {trend.loading ? (
          <Skeleton className='h-8 w-32' />
        ) : (
          <span className='text-[1.75rem] leading-9 font-semibold tabular-nums'>
            {formatQuota(remainQuota)}
          </span>
        )}
      </div>

      <div className='flex flex-col gap-2'>
        <div className='flex items-center justify-between text-xs'>
          <span className='text-muted-foreground'>{t('Quota used')}</span>
          <span className='text-foreground font-medium tabular-nums'>
            {formatNumber(Math.round(usedPercent), locale)}%
          </span>
        </div>
        <Progress
          value={usedPercent}
          className='w-full [&_[data-slot=progress-track]]:h-1.5'
          aria-label={t('Quota used')}
        />
      </div>

      <dl className='grid grid-cols-2 gap-2'>
        <div className='bg-muted flex flex-col gap-1 rounded-md px-3 py-2.5'>
          <dt className='text-muted-foreground text-xs leading-4'>
            {t('Last 24h usage')}
          </dt>
          <dd className='text-sm leading-5 font-semibold tabular-nums'>
            {last24hUsage}
          </dd>
        </div>
        <div className='bg-muted flex flex-col gap-1 rounded-md px-3 py-2.5'>
          <dt className='text-muted-foreground flex items-center gap-1 text-xs leading-4'>
            <Timer className='size-3 shrink-0' aria-hidden='true' />
            <span className='truncate'>{t('Runway')}</span>
          </dt>
          <dd className='text-sm leading-5 font-semibold tabular-nums'>
            {runwayValue}
          </dd>
        </div>
      </dl>

      <Button
        variant='outline'
        className='mt-auto w-full justify-between'
        render={<Link to='/wallet' />}
      >
        <span>{t('Wallet')}</span>
        <ArrowRight data-icon='inline-end' />
      </Button>
    </ArcoCard>
  )
}
