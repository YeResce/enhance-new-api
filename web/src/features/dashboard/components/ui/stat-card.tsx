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
import type { LucideIcon } from 'lucide-react'
import { useId, type ReactNode } from 'react'

import { ArcoCard, ArcoTag, type ArcoTagTone } from '@/components/arco'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

export type StatCardTone =
  | 'primary'
  | 'success'
  | 'warning'
  | 'destructive'
  | 'cyan'
  | 'purple'
  | 'gold'

const TONE_TEXT: Record<StatCardTone, string> = {
  primary: 'text-primary',
  success: 'text-success',
  warning: 'text-warning',
  destructive: 'text-destructive',
  cyan: 'text-chart-2',
  purple: 'text-chart-3',
  gold: 'text-chart-4',
}

const TONE_TILE: Record<StatCardTone, string> = {
  primary: 'bg-primary/10 text-primary',
  success: 'bg-success/10 text-success',
  warning: 'bg-warning/10 text-warning',
  destructive: 'bg-destructive/10 text-destructive',
  cyan: 'bg-chart-2/10 text-chart-2',
  purple: 'bg-chart-3/10 text-chart-3',
  gold: 'bg-chart-4/10 text-chart-4',
}

interface StatCardProps {
  title: string
  value: string
  description?: string
  icon: LucideIcon
  tone?: StatCardTone
  sparkline?: number[]
  sparklineVariant?: 'line' | 'bars'
  tag?: { label: string; tone: ArcoTagTone }
  footer?: ReactNode
  loading?: boolean
  className?: string
}

function buildLineSparkline(values: number[]) {
  const width = 200
  const height = 34
  const padding = 3
  const max = Math.max(...values)
  const min = Math.min(...values)
  const range = max - min

  const points = values.map((value, index) => {
    const x =
      values.length === 1 ? width / 2 : (index / (values.length - 1)) * width
    let normalized = 0
    if (range > 0) {
      normalized = (value - min) / range
    } else if (max > 0) {
      normalized = 0.5
    }
    return { x, y: height - padding - normalized * (height - padding * 2) }
  })

  const linePath = points
    .map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x} ${point.y}`)
    .join(' ')
  const firstPoint = points.at(0)
  const lastPoint = points.at(-1)
  if (!firstPoint || !lastPoint) return null

  return {
    linePath,
    areaPath: `${linePath} L ${lastPoint.x} ${height} L ${firstPoint.x} ${height} Z`,
  }
}

function Sparkline(props: {
  values: number[]
  tone: StatCardTone
  variant: 'line' | 'bars'
}) {
  const rawId = useId()
  const gradientId = `stat-spark-${rawId.replaceAll(':', '')}`
  const sanitized = props.values.map((value) => Math.max(0, Number(value) || 0))

  if (props.variant === 'bars') {
    const max = Math.max(...sanitized)
    const bars = sanitized.map((value, position) => ({
      position,
      value,
      height: max > 0 ? Math.max(6, (value / max) * 100) : 6,
    }))

    return (
      <div
        className={cn('flex h-7 items-end gap-[3px]', TONE_TEXT[props.tone])}
        aria-hidden='true'
      >
        {bars.map((bar) => (
          <span
            key={bar.position}
            className='flex-1 rounded-xs bg-current'
            style={{
              height: `${bar.height}%`,
              opacity: max > 0 && bar.value === 0 ? 0.18 : 0.7,
            }}
          />
        ))}
      </div>
    )
  }

  const paths = buildLineSparkline(sanitized)
  if (!paths) return <div className='h-7' aria-hidden='true' />

  return (
    <div
      className={cn('h-7 overflow-hidden', TONE_TEXT[props.tone])}
      aria-hidden='true'
    >
      <svg
        viewBox='0 0 200 34'
        preserveAspectRatio='none'
        className='size-full'
      >
        <defs>
          <linearGradient id={gradientId} x1='0' x2='0' y1='0' y2='1'>
            <stop offset='0%' stopColor='currentColor' stopOpacity='0.22' />
            <stop offset='100%' stopColor='currentColor' stopOpacity='0' />
          </linearGradient>
        </defs>
        <path d={paths.areaPath} fill={`url(#${gradientId})`} />
        <path
          d={paths.linePath}
          fill='none'
          stroke='currentColor'
          strokeLinecap='round'
          strokeLinejoin='round'
          strokeWidth='2'
          vectorEffect='non-scaling-stroke'
        />
      </svg>
    </div>
  )
}

/**
 * Arco Design statistic card: tinted icon tile, quiet label, one dominant
 * number, and an optional footer strip for trend or sparkline context.
 */
export function StatCard(props: StatCardProps) {
  const Icon = props.icon
  const tone = props.tone ?? 'primary'

  return (
    <ArcoCard hoverable bodyClassName='gap-2 p-3.5'>
      <div className='flex items-start justify-between gap-2'>
        <div className='flex min-w-0 flex-col gap-1.5'>
          <span className='text-muted-foreground truncate text-xs leading-4 font-medium'>
            {props.title}
          </span>
          {props.loading ? (
            <Skeleton className='h-8 w-24' />
          ) : (
            <span className='text-foreground truncate text-[1.375rem] leading-7 font-semibold tabular-nums'>
              {props.value}
            </span>
          )}
        </div>
        <span
          className={cn(
            'flex size-8 shrink-0 items-center justify-center rounded-md',
            TONE_TILE[tone]
          )}
          aria-hidden='true'
        >
          <Icon className='size-4' />
        </span>
      </div>

      <div className='flex min-h-5 items-center gap-1.5'>
        {props.tag != null && (
          <ArcoTag tone={props.tag.tone} dot>
            {props.tag.label}
          </ArcoTag>
        )}
        {props.description != null && (
          <span className='text-muted-foreground truncate text-xs leading-4'>
            {props.description}
          </span>
        )}
      </div>

      {(props.sparkline?.length ?? 0) > 0 && !props.loading && (
        <div className='mt-auto pt-1'>
          <Sparkline
            values={props.sparkline ?? []}
            tone={tone}
            variant={props.sparklineVariant ?? 'line'}
          />
        </div>
      )}

      {props.footer}
    </ArcoCard>
  )
}
