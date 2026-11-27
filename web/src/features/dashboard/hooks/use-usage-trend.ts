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
import { useMemo } from 'react'

import { requireServerSuccess } from '@/lib/server-error-message'
import { computeTimeRange } from '@/lib/time'
import { useAuthStore } from '@/stores/auth-store'

import { getUserQuotaDates } from '../api'
import {
  buildBalanceSeries,
  buildUsageBuckets,
  sumBucketQuota,
  type UsageBucket,
} from '../lib/usage-series'

/** The overview trend always covers the trailing 24 hours. */
export const OVERVIEW_TREND_HOURS = 24

export interface UsageTrendResult {
  buckets: UsageBucket[]
  balanceSeries: number[]
  recentUsage: number
  loading: boolean
  failed: boolean
  refetch: () => void
}

/**
 * Shared 24h usage series for the overview page. Callers derive their own
 * bucket resolution (sparkline vs. chart) from one request.
 */
export function useUsageTrend(bucketCount: number): UsageTrendResult {
  const user = useAuthStore((state) => state.auth.user)
  const remainQuota = Number(user?.quota ?? 0)
  const range = useMemo(() => computeTimeRange(OVERVIEW_TREND_HOURS / 24), [])

  const query = useQuery({
    queryKey: [
      'dashboard',
      'overview',
      'usage-trend',
      range.start_timestamp,
      range.end_timestamp,
    ],
    queryFn: async () =>
      requireServerSuccess(
        await getUserQuotaDates({
          start_timestamp: range.start_timestamp,
          end_timestamp: range.end_timestamp,
          default_time: 'hour',
        })
      ),
    staleTime: 60 * 1000,
  })

  const items = query.data?.data

  const series = useMemo(() => {
    const buckets = buildUsageBuckets(
      items ?? [],
      range.start_timestamp,
      range.end_timestamp,
      bucketCount
    )

    return {
      buckets,
      balanceSeries: buildBalanceSeries(buckets, remainQuota),
      recentUsage: sumBucketQuota(buckets),
      loading: query.isLoading,
      failed: query.isError,
    }
  }, [
    items,
    range.start_timestamp,
    range.end_timestamp,
    bucketCount,
    remainQuota,
    query.isLoading,
    query.isError,
  ])
  return { ...series, refetch: () => void query.refetch() }
}
