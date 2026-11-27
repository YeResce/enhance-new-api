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
import { Wallet } from 'lucide-react'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'

import { useSummaryCardsConfig } from '@/features/dashboard/hooks/use-dashboard-config'
import { useUsageTrend } from '@/features/dashboard/hooks/use-usage-trend'
import { getHealthState, getRunwayDays } from '@/features/dashboard/lib/usage-series'
import { useStatus } from '@/hooks/use-status'
import { getCurrencyLabel, isCurrencyDisplayEnabled } from '@/lib/currency'
import { formatNumber, formatQuota } from '@/lib/format'
import { useAuthStore } from '@/stores/auth-store'

import { StatCard, type StatCardTone } from '../ui/stat-card'

/** Sparkline resolution for the KPI strip — coarse enough to read at 32px. */
const KPI_SPARKLINE_BUCKETS = 12

const CARD_TONES: Record<string, StatCardTone> = {
  todayUsage: 'warning',
  usage: 'cyan',
  requests: 'purple',
}

interface SparklineSpec {
  values?: number[]
  variant: 'line' | 'bars'
}

/** Which series backs each counter card, if any. */
function resolveSparkline(
  key: string,
  usage: number[],
  requests: number[]
): SparklineSpec {
  if (key === 'requests') return { values: requests, variant: 'line' }
  if (key === 'todayUsage') return { values: usage, variant: 'bars' }
  return { variant: 'bars' }
}

/**
 * Four Arco statistic cards across the top of the overview: balance health
 * first, then the three usage counters from the shared config hook.
 */
export function SummaryCards() {
  const { t } = useTranslation()
  const user = useAuthStore((state) => state.auth.user)
  const { status, loading: statusLoading } = useStatus()
  const trend = useUsageTrend(KPI_SPARKLINE_BUCKETS)

  const remainQuota = Number(user?.quota ?? 0)
  const usedQuota = Number(user?.used_quota ?? 0)
  const requestCount = Number(user?.request_count ?? 0)

  const statusCurrencyFlag =
    typeof status?.display_in_currency === 'boolean'
      ? Boolean(status.display_in_currency)
      : undefined
  const currencyEnabled =
    statusCurrencyFlag !== undefined
      ? statusCurrencyFlag
      : isCurrencyDisplayEnabled()
  const currencyLabel = currencyEnabled ? getCurrencyLabel() : 'Tokens'

  const health = getHealthState(remainQuota, trend.recentUsage)
  const runwayDays = getRunwayDays(remainQuota, trend.recentUsage)

  const usageSeries = useMemo(
    () => trend.buckets.map((bucket) => bucket.quota),
    [trend.buckets]
  )
  const requestSeries = useMemo(
    () => trend.buckets.map((bucket) => bucket.count),
    [trend.buckets]
  )

  const balanceTag = useMemo(
    () => ({ label: t(health.labelKey), tone: health.tone }),
    [health.labelKey, health.tone, t]
  )

  let runwayDisplay: string
  if (runwayDays !== null) {
    if (runwayDays < 1) {
      runwayDisplay = t('Less than 1 day left')
    } else if (runwayDays > 999) {
      runwayDisplay = `999+ ${t('days')}`
    } else {
      runwayDisplay = `~${formatNumber(Math.floor(runwayDays))} ${t('days')}`
    }
  } else if (remainQuota <= 0) {
    runwayDisplay = t('Balance depleted')
  } else {
    runwayDisplay = t('No recent usage')
  }

  const cards = useSummaryCardsConfig({
    todayUsageDisplay: formatQuota(trend.recentUsage),
    usedDisplay: formatQuota(usedQuota),
    requestCountDisplay: formatNumber(requestCount),
    currencyEnabled,
    currencyLabel,
  })

  return (
    <div className='grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4'>
      <StatCard
        title={t('Credit remaining')}
        value={formatQuota(remainQuota)}
        description={runwayDisplay}
        icon={Wallet}
        tone='primary'
        tag={balanceTag}
        sparkline={trend.balanceSeries}
        sparklineVariant='line'
        loading={trend.loading}
      />

      {cards.map((card) => {
        const sparkline = resolveSparkline(
          card.key,
          usageSeries,
          requestSeries
        )

        return (
          <StatCard
            key={card.key}
            title={card.title}
            value={card.value}
            description={card.description}
            icon={card.icon}
            tone={CARD_TONES[card.key] ?? 'primary'}
            sparkline={sparkline.values}
            sparklineVariant={sparkline.variant}
            loading={statusLoading || trend.loading}
          />
        )
      })}
    </div>
  )
}
