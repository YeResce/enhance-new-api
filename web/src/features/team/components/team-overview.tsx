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
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from '@tanstack/react-router'

import { StatusBadge } from '@/components/status-badge'
import { TitledCard } from '@/components/ui/titled-card'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import { formatQuota } from '@/lib/format'
import { getTeamUsageSummary } from '../api'
import type { TeamSelfData, TeamUsageSummary } from '../types'

interface Props {
  self: TeamSelfData
  onRefresh: () => void | Promise<void>
}

const teamStatusVariant: Record<string, 'success' | 'warning' | 'danger' | 'neutral'> =
  {
    active: 'success',
    grace: 'warning',
    frozen: 'danger',
    dissolved: 'neutral',
  }

// TeamOverview renders the workbench status banner, quota card and seat card
// (§10.2 工作台).
export function TeamOverview(props: Props) {
  const { t } = useTranslation()
  const { team, member, seat, subscription, quota } = props.self
  const [summary, setSummary] = useState<TeamUsageSummary | null>(null)
  const [seats, setSeats] = useState<Record<string, number> | null>(null)

  useEffect(() => {
    const load = async () => {
      const res = await getTeamUsageSummary()
      if (res.success && res.data) {
        setSummary(res.data.summary)
        setSeats(res.data.seats ?? null)
      }
    }
    void load()
  }, [props.onRefresh])

  const poolGranted = quota?.pool_cycle_granted ?? 0
  const poolUsed = quota?.pool_cycle_used ?? 0
  const seatGranted = seat?.cycle_granted ?? 0
  const seatUsed = seat?.cycle_used ?? 0
  const baseTotal = quota?.pool_cycle_granted ? poolGranted : seatGranted
  const baseUsed = quota?.pool_cycle_granted ? poolUsed : seatUsed
  const percent = baseTotal > 0 ? Math.min(100, Math.round((baseUsed / baseTotal) * 100)) : 0

  return (
    <div className='flex flex-col gap-4'>
      <TitledCard
        title={team?.name ?? t('Team')}
        description={t('Team status and subscription')}
        icon={<span />}
        disableHoverEffect
        contentClassName='space-y-4'
      >
        <div className='flex flex-wrap items-center gap-2'>
          <StatusBadge
            label={t(team?.status?.toUpperCase() || 'ACTIVE')}
            variant={teamStatusVariant[team?.status ?? ''] ?? 'neutral'}
            copyable={false}
          />
          {subscription ? (
            <span className='text-muted-foreground text-xs'>
              {t('Subscription ends')}: {new Date(subscription.end_time * 1000).toLocaleString()}
            </span>
          ) : (
            <span className='text-muted-foreground text-xs'>
              {t('No active subscription')}
            </span>
          )}
          <span className='flex-1' />
          <Button size='sm' variant='outline' render={<Link to='/team-plans' />}>
            {t('Purchase Seats')}
          </Button>
        </div>
      </TitledCard>

      <TitledCard
        title={t('Quota')}
        icon={<span />}
        disableHoverEffect
        contentClassName='space-y-3'
      >
        {!summary ? (
          <Skeleton className='h-16 w-full' />
        ) : (
          <div className='space-y-3'>
            <Progress value={percent} className='h-2' />
            <div className='text-muted-foreground flex flex-wrap gap-x-6 gap-y-1 text-xs'>
              <span>
                {t('Base used')} / {t('Base total')}: {formatQuota(baseUsed)} /{' '}
                {formatQuota(baseTotal)}
              </span>
              <span>
                {t('Add-on balance')}: {formatQuota(seat?.addon_balance ?? quota?.pool_addon_balance ?? 0)}
              </span>
              <span>
                {t('Cycle')}: {subscription ? new Date(subscription.cycle_start * 1000).toLocaleDateString() : '-'} →{' '}
                {subscription ? new Date(subscription.cycle_end * 1000).toLocaleDateString() : '-'}
              </span>
            </div>
            <div className='text-muted-foreground flex flex-wrap gap-x-6 gap-y-1 text-xs'>
              <span>
                {t('Requests')}: {summary.requests}
              </span>
              <span>
                {t('Total Tokens')}: {summary.total_tokens}
              </span>
            </div>
          </div>
        )}
      </TitledCard>

      <TitledCard
        title={t('Seats')}
        icon={<span />}
        disableHoverEffect
        contentClassName='space-y-3'
      >
        {seats ? (
          <div className='text-muted-foreground flex flex-wrap gap-x-6 gap-y-1 text-xs'>
            <span>
              {t('Active')}: {seats.active ?? 0}
            </span>
            <span>
              {t('Available')}: {seats.available ?? 0}
            </span>
            <span>
              {t('Invited')}: {seats.invited ?? 0}
            </span>
            <span>
              {t('Locked')}: {seats.locked ?? 0}
            </span>
            <span>
              {t('My seat')}: {seat ? `#${seat.seat_index} (${seat.status})` : '-'}
            </span>
            <span className='flex-1' />
            <span>
              {t('Member usage')}: {member?.cycle_base_used ?? 0} quota
            </span>
          </div>
        ) : (
          <Skeleton className='h-10 w-full' />
        )}
      </TitledCard>
    </div>
  )
}
