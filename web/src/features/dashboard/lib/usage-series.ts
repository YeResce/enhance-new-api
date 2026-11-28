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
import type { TFunction } from 'i18next'

import type { ArcoTagTone } from '@/components/arco'
import { formatNumber } from '@/lib/format'

import type { QuotaDataItem } from '../types'

export interface UsageBucket {
  /** Bucket start, unix seconds. */
  start: number
  quota: number
  count: number
}

/**
 * Fold `quota_data` rows into fixed-width buckets spanning the requested
 * range. Rows outside the range are ignored so a stale row can never stretch
 * the axis, and an empty response still yields labelled empty buckets.
 */
export function buildUsageBuckets(
  items: QuotaDataItem[],
  rangeStart: number,
  rangeEnd: number,
  bucketCount: number
): UsageBucket[] {
  const span = Math.max(1, rangeEnd - rangeStart)
  const width = span / bucketCount
  const buckets: UsageBucket[] = Array.from(
    { length: bucketCount },
    (_, index) => ({
      start: rangeStart + Math.round(index * width),
      quota: 0,
      count: 0,
    })
  )

  for (const item of items) {
    const timestamp = Number(item.created_at) || rangeStart
    if (timestamp < rangeStart || timestamp > rangeEnd) continue
    const index = Math.min(
      bucketCount - 1,
      Math.max(0, Math.floor((timestamp - rangeStart) / width))
    )
    const bucket = buckets[index]
    bucket.quota += Number(item.quota) || 0
    bucket.count += Number(item.count) || 0
  }

  return buckets
}

/**
 * Replay usage backwards from the current balance to approximate how the
 * balance moved across the same buckets. Bucket 0 is the balance before the
 * oldest bucket's usage; the last bucket is the current balance.
 */
export function buildBalanceSeries(
  buckets: UsageBucket[],
  currentBalance: number
): number[] {
  const series = Array.from({ length: buckets.length }, () => 0)
  let balance = currentBalance

  for (let index = buckets.length - 1; index >= 0; index--) {
    series[index] = Math.max(0, balance)
    balance += buckets[index]?.quota ?? 0
  }

  return series
}

export function sumBucketQuota(buckets: UsageBucket[]): number {
  return buckets.reduce((total, bucket) => total + bucket.quota, 0)
}

/**
 * Plain-language runway for the balance cards. Callers pass the translated
 * function and resolved Intl locale so the text follows the active language.
 */
export function describeRunway(
  runwayDays: number | null,
  remainQuota: number,
  t: TFunction,
  locale: Intl.LocalesArgument
): string {
  if (runwayDays === null) {
    return remainQuota <= 0 ? t('Balance depleted') : t('No recent usage')
  }
  if (runwayDays < 1) return t('Less than 1 day left')
  if (runwayDays > 999) return t('{{days}}+ days', { days: 999 })
  return t('~{{days}} days', {
    days: formatNumber(Math.floor(runwayDays), locale),
  })
}

export type HealthLevel = 'healthy' | 'caution' | 'critical'

export interface HealthState {
  level: HealthLevel
  tone: ArcoTagTone
  labelKey: string
  dotClass: string
}

const HEALTH_STATES: Record<HealthLevel, HealthState> = {
  healthy: {
    level: 'healthy',
    tone: 'success',
    labelKey: 'Healthy',
    dotClass: 'bg-success',
  },
  caution: {
    level: 'caution',
    tone: 'warning',
    labelKey: 'Low balance',
    dotClass: 'bg-warning',
  },
  critical: {
    level: 'critical',
    tone: 'danger',
    labelKey: 'Balance depleted',
    dotClass: 'bg-destructive',
  },
}

/** Days of service left at the recent burn rate, or `null` when unknown. */
export function getRunwayDays(
  remainQuota: number,
  recentUsage: number
): number | null {
  if (remainQuota <= 0 || recentUsage <= 0) return null
  const days = remainQuota / recentUsage
  return Number.isFinite(days) ? days : null
}

export function getHealthState(
  remainQuota: number,
  recentUsage: number
): HealthState {
  if (remainQuota <= 0) return HEALTH_STATES.critical
  const days = getRunwayDays(remainQuota, recentUsage)
  if (days !== null && days < 3) return HEALTH_STATES.caution
  return HEALTH_STATES.healthy
}
