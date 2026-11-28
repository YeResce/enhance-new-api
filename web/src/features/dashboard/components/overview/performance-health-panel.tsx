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
import { Gauge, HeartPulse, Timer, type LucideIcon } from 'lucide-react'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'

import { ArcoCard } from '@/components/arco'
import { ErrorState } from '@/components/error-state'
import { IconBadge } from '@/components/ui/icon-badge'
import { Skeleton } from '@/components/ui/skeleton'
import { getDashboardPerfMetricsSummary } from '@/features/performance-metrics/api'
import {
  formatLatency,
  formatThroughput,
  formatUptimePct,
  getSuccessRateDotClass,
  getSuccessRateTextClass,
} from '@/features/performance-metrics/lib/format'
import { requireServerSuccess } from '@/lib/server-error-message'
import { cn } from '@/lib/utils'

const PERFORMANCE_WINDOW_HOURS = 24
const TOP_MODEL_LIMIT = 6

/** Admin-only routing health: success rate, latency and throughput. */
export function PerformanceHealthPanel() {
  const { t } = useTranslation()
  const metricsQuery = useQuery({
    queryKey: ['dashboard-perf-metrics-summary', PERFORMANCE_WINDOW_HOURS],
    queryFn: async () =>
      requireServerSuccess(
        await getDashboardPerfMetricsSummary(PERFORMANCE_WINDOW_HOURS)
      ),
    staleTime: 60 * 1000,
  })

  const models = useMemo(
    () => metricsQuery.data?.data.models ?? [],
    [metricsQuery.data]
  )
  const summary = metricsQuery.data?.data.summary
  const topModels = useMemo(() => models.slice(0, TOP_MODEL_LIMIT), [models])
  const loading = metricsQuery.isLoading

  return (
    <ArcoCard
      title={t('Performance health')}
      description={t('Performance metrics for the last 24 hours')}
      icon={
        <IconBadge tone='success' size='sm'>
          <HeartPulse />
        </IconBadge>
      }
      bodyClassName='gap-3'
    >
      {metricsQuery.isError ? (
        <ErrorState
          title={t('Failed to load performance health')}
          description={t('Routing health is shown once the data loads.')}
          onRetry={() => void metricsQuery.refetch()}
          className='min-h-40'
        />
      ) : (
        <>
          <div className='grid grid-cols-1 gap-2 sm:grid-cols-3'>
            <MetricCell
              icon={HeartPulse}
              label={t('Success rate')}
              value={formatUptimePct(summary?.success_rate ?? Number.NaN)}
              loading={loading}
              valueClassName={getSuccessRateTextClass(
                summary?.success_rate ?? Number.NaN
              )}
            />
            <MetricCell
              icon={Timer}
              label={t('Average latency')}
              value={formatLatency(summary?.avg_latency_ms ?? 0)}
              loading={loading}
            />
            <MetricCell
              icon={Gauge}
              label={t('Throughput')}
              value={formatThroughput(summary?.avg_tps ?? 0)}
              loading={loading}
            />
          </div>

          {loading ? (
            <div className='flex flex-col gap-1.5'>
              {['success', 'latency', 'throughput'].map((key) => (
                <Skeleton key={key} className='h-5 w-full' />
              ))}
            </div>
          ) : (
            topModels.length > 0 && (
              <div className='flex flex-col gap-1.5'>
                <span className='text-muted-foreground text-xs font-medium'>
                  {t('Top models by traffic')}
                </span>
                <div className='grid grid-cols-1 gap-x-4 sm:grid-cols-2'>
                  {topModels.map((model) => (
                    <div
                      key={model.model_name}
                      className='flex items-center justify-between gap-2 py-0.5'
                    >
                      <span className='text-muted-foreground min-w-0 flex-1 truncate font-mono text-xs'>
                        {model.model_name}
                      </span>
                      <span className='inline-flex shrink-0 items-center gap-1'>
                        <span
                          className={cn(
                            'size-1.5 rounded-full',
                            getSuccessRateDotClass(model.success_rate)
                          )}
                          aria-hidden='true'
                        />
                        <span
                          className={cn(
                            'text-xs font-semibold tabular-nums',
                            getSuccessRateTextClass(model.success_rate)
                          )}
                        >
                          {formatUptimePct(model.success_rate)}
                        </span>
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )
          )}
        </>
      )}
    </ArcoCard>
  )
}

function MetricCell(props: {
  icon: LucideIcon
  label: string
  value: string
  loading: boolean
  valueClassName?: string
}) {
  const Icon = props.icon

  return (
    <div className='bg-muted flex flex-col gap-0.5 rounded-md px-3 py-2'>
      <span className='text-muted-foreground flex items-center gap-1 text-xs leading-4'>
        <Icon className='size-3 shrink-0' aria-hidden='true' />
        <span className='truncate'>{props.label}</span>
      </span>
      {props.loading ? (
        <Skeleton className='h-5 w-16' />
      ) : (
        <span
          className={cn(
            'text-sm leading-5 font-semibold tabular-nums',
            props.valueClassName
          )}
        >
          {props.value}
        </span>
      )}
    </div>
  )
}
