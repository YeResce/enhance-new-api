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
import { TrendingUp } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'

import { ArcoCard, ArcoSegmented } from '@/components/arco'
import { ErrorState } from '@/components/error-state'
import { IconBadge } from '@/components/ui/icon-badge'
import { Skeleton } from '@/components/ui/skeleton'
import { useUsageTrend } from '@/features/dashboard/hooks/use-usage-trend'
import { toIntlLocale } from '@/i18n/languages'
import dayjs from '@/lib/dayjs'
import { formatCompactNumber, formatNumber, formatQuota } from '@/lib/format'

const TREND_BUCKETS = 24

type TrendMetric = 'quota' | 'count'

interface TrendPoint {
  label: string
  quota: number
  count: number
}

/**
 * Hourly consumption for the last 24 hours, drawn in the Arco chart idiom:
 * hairline grid, no chart frame, single tinted area, blue or cyan by metric.
 */
export function UsageTrendChart() {
  const { t, i18n } = useTranslation()
  const [metric, setMetric] = useState<TrendMetric>('quota')
  const trend = useUsageTrend(TREND_BUCKETS)
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)

  const points = useMemo<TrendPoint[]>(
    () =>
      trend.buckets.map((bucket) => ({
        label: dayjs(bucket.start * 1000).format('HH:mm'),
        quota: bucket.quota,
        count: bucket.count,
      })),
    [trend.buckets]
  )

  const total = useMemo(
    () =>
      points.reduce(
        (sum, point) => sum + (metric === 'quota' ? point.quota : point.count),
        0
      ),
    [metric, points]
  )

  const color = metric === 'quota' ? 'var(--chart-1)' : 'var(--chart-2)'
  const gradientId = `overview-trend-${metric}`
  const hasData = total > 0

  const metricLabel = metric === 'quota' ? t('Consumption') : t('Requests')
  const totalDisplay =
    metric === 'quota' ? formatQuota(total) : formatNumber(total, locale)

  return (
    <ArcoCard
      title={t('Usage trend')}
      description={t('Hourly detail for the last 24 hours')}
      icon={
        <IconBadge tone='primary' size='sm'>
          <TrendingUp />
        </IconBadge>
      }
      extra={
        <ArcoSegmented<TrendMetric>
          value={metric}
          onChange={setMetric}
          label={t('Chart metric')}
          options={[
            { value: 'quota', label: t('Consumption') },
            { value: 'count', label: t('Requests') },
          ]}
        />
      }
      bodyClassName='gap-3'
    >
      {trend.failed ? (
        <ErrorState
          title={t('Failed to load usage trend')}
          description={t('No usage is shown until the data loads.')}
          onRetry={trend.refetch}
          className='min-h-52'
        />
      ) : (
        <>
          <div className='flex items-baseline gap-2'>
            {trend.loading ? (
              <Skeleton className='h-7 w-28' />
            ) : (
              <span className='text-xl leading-7 font-semibold tabular-nums'>
                {totalDisplay}
              </span>
            )}
            <span className='text-muted-foreground text-xs'>{metricLabel}</span>
          </div>

          <div className='min-w-0 flex-1'>
            {trend.loading ? (
              <Skeleton className='h-60 w-full' />
            ) : (
              <div className='relative'>
                <ResponsiveContainer width='100%' height={240}>
                  <AreaChart
                    data={points}
                    margin={{ top: 8, right: 4, bottom: 0, left: -12 }}
                  >
                    <defs>
                      <linearGradient
                        id={gradientId}
                        x1='0'
                        x2='0'
                        y1='0'
                        y2='1'
                      >
                        <stop
                          offset='0%'
                          stopColor={color}
                          stopOpacity={0.22}
                        />
                        <stop
                          offset='100%'
                          stopColor={color}
                          stopOpacity={0.02}
                        />
                      </linearGradient>
                    </defs>
                    <CartesianGrid
                      vertical={false}
                      stroke='var(--border)'
                      strokeDasharray='3 3'
                    />
                    <XAxis
                      dataKey='label'
                      tickLine={false}
                      axisLine={false}
                      minTickGap={28}
                      tickMargin={8}
                      tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }}
                    />
                    <YAxis
                      width={52}
                      tickLine={false}
                      axisLine={false}
                      tickMargin={4}
                      tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }}
                      tickFormatter={(value: number) =>
                        formatCompactNumber(value, locale)
                      }
                    />
                    <Tooltip
                      cursor={{
                        stroke: 'var(--border)',
                        strokeWidth: 1,
                        strokeDasharray: '3 3',
                      }}
                      contentStyle={{
                        background: 'var(--popover)',
                        border: '1px solid var(--border)',
                        borderRadius: 4,
                        boxShadow: 'var(--arco-shadow-2)',
                        fontSize: 12,
                        padding: '8px 10px',
                      }}
                      labelStyle={{
                        color: 'var(--muted-foreground)',
                        marginBottom: 4,
                      }}
                      itemStyle={{ color: 'var(--foreground)' }}
                      formatter={(value) => [
                        metric === 'quota'
                          ? formatQuota(Number(value))
                          : formatNumber(Number(value), locale),
                        metricLabel,
                      ]}
                    />
                    <Area
                      type='monotone'
                      dataKey={metric}
                      stroke={color}
                      strokeWidth={2}
                      fill={`url(#${gradientId})`}
                      dot={false}
                      activeDot={{
                        r: 3,
                        strokeWidth: 2,
                        stroke: 'var(--card)',
                        fill: color,
                      }}
                      isAnimationActive={false}
                    />
                  </AreaChart>
                </ResponsiveContainer>
                {!hasData && (
                  <div className='pointer-events-none absolute inset-0 flex items-center justify-center'>
                    <span className='bg-card/90 text-muted-foreground rounded-sm px-2 py-1 text-xs'>
                      {t('No usage in the last 24 hours')}
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>
        </>
      )}
    </ArcoCard>
  )
}
