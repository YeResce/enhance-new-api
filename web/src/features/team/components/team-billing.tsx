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
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import type { ColumnDef } from '@tanstack/react-table'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { ArcoCard, ArcoTag, type ArcoTagTone } from '@/components/arco'
import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { LoadingState } from '@/components/loading-state'
import { Button, buttonVariants } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { toIntlLocale } from '@/i18n/languages'
import { formatCurrencyFromUSD } from '@/lib/currency'
import { formatNumber, formatQuota, formatTimestampToDate } from '@/lib/format'
import { handleServerError } from '@/lib/handle-server-error'
import { requireServerSuccess } from '@/lib/server-error-message'

import {
  createTeamOrder,
  getTeamSubscription,
  listTeamPacks,
  type CreateTeamOrderRequest,
} from '../api'
import { teamScope, teamSeatsQuery } from '../queries'
import type { TeamOrder, TeamSelfData } from '../types'
import { TeamDataList } from './team-data-list'

const TEAM_ORDER_KIND_LABELS: Record<string, string> = {
  seat: 'Team seats',
  renewal: 'Team renewal',
  addon: 'Add-on pack',
  refund: 'Refund',
}
const TEAM_ORDER_STATUS_LABELS: Record<string, string> = {
  pending: 'Pending',
  success: 'Success',
  expired: 'Expired',
  cancelled: 'Cancelled',
  refunded: 'Refunded',
}
const ORDER_STATUS_TONE: Record<string, ArcoTagTone> = {
  success: 'success',
  pending: 'warning',
  expired: 'danger',
}

export function TeamBilling(props: { self: TeamSelfData }) {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const [seatId, setSeatId] = useState<string | null>(null)
  const [pendingOrder, setPendingOrder] =
    useState<CreateTeamOrderRequest | null>(null)
  const submitting = useRef(false)
  const canManageBilling =
    props.self.member?.role === 'owner' ||
    props.self.member?.capabilities?.includes('manage_billing') === true
  const scope = teamScope(props.self)
  const subscriptionQuery = useQuery({
    queryKey: [...scope, 'subscription'],
    queryFn: async () =>
      requireServerSuccess(await getTeamSubscription()).data ?? null,
    meta: { errorToast: false },
  })
  const packsQuery = useQuery({
    queryKey: [...scope, 'packs'],
    queryFn: async () =>
      requireServerSuccess(await listTeamPacks()).data ?? null,
    meta: { errorToast: false },
  })
  const subscription = subscriptionQuery.data?.subscription ?? null
  const packs = packsQuery.isSuccess ? (packsQuery.data?.packs ?? []) : []
  const sharedPool = packsQuery.data?.shared_pool === true
  const needsSeat = canManageBilling && packs.length > 0 && !sharedPool
  const seats = useQuery({ ...teamSeatsQuery(props.self), enabled: needsSeat })
  const seatOptions = (seats.data ?? [])
    .filter((seat) => seat.status === 'active')
    .sort((a, b) => a.seat_index - b.seat_index)
    .map((seat) => ({
      value: String(seat.id),
      label: `#${formatNumber(seat.seat_index, locale)}`,
    }))
  const selectedSeat = seatOptions.find((seat) => seat.value === seatId)
  const activeSubscription = subscription?.status === 'active'

  const submitOrder = async (order: CreateTeamOrderRequest) => {
    if (!canManageBilling || submitting.current) return
    submitting.current = true
    setPendingOrder(order)
    const errorMessage =
      order.kind === 'renewal' ? t('Renewal failed') : t('Purchase failed')
    try {
      const response = requireServerSuccess(await createTeamOrder(order))
      const tradeNo = response.data?.trade_no
      if (!tradeNo) throw new Error(errorMessage)
      await queryClient.invalidateQueries({
        queryKey: [...scope, 'subscription'],
      })
      await navigate({ to: '/bills/$billId', params: { billId: tradeNo } })
    } catch (error) {
      handleServerError(error, errorMessage)
    } finally {
      submitting.current = false
      setPendingOrder(null)
    }
  }

  const orderColumns: ColumnDef<TeamOrder>[] = [
    {
      id: 'kind',
      header: t('Kind'),
      meta: { mobileTitle: true },
      cell: ({ row }) =>
        t(TEAM_ORDER_KIND_LABELS[row.original.kind] ?? row.original.kind),
    },
    {
      id: 'amount',
      header: t('Amount'),
      cell: ({ row }) => formatCurrencyFromUSD(row.original.money),
    },
    {
      id: 'status',
      header: t('Status'),
      meta: { mobileBadge: true },
      cell: ({ row: { original: order } }) => (
        <ArcoTag dot tone={ORDER_STATUS_TONE[order.status] ?? 'neutral'}>
          {t(TEAM_ORDER_STATUS_LABELS[order.status] ?? order.status)}
        </ArcoTag>
      ),
    },
    {
      id: 'time',
      header: t('Time'),
      cell: ({ row }) => formatTimestampToDate(row.original.create_time),
    },
    {
      id: 'trade',
      header: t('Trade No'),
      cell: ({ row }) => (
        <code className='text-muted-foreground text-xs [overflow-wrap:anywhere]'>
          {row.original.trade_no}
        </code>
      ),
    },
  ]

  return (
    <>
      <ArcoCard
        title={t('Current subscription')}
        headerClassName='h-auto min-h-11 flex-wrap gap-y-1 py-2 [&_h3]:whitespace-normal'
        extra={
          canManageBilling && (
            <div className='flex max-w-[calc(100vw-4.5rem)] flex-wrap gap-2'>
              <Link
                to='/team-plans'
                className={buttonVariants({
                  size: 'sm',
                  variant: 'outline',
                  className: 'h-auto min-h-7 whitespace-normal',
                })}
              >
                {t('Purchase Seats')}
              </Link>
              {activeSubscription && !subscriptionQuery.isError && (
                <Button
                  size='sm'
                  className='h-auto min-h-7 whitespace-normal'
                  disabled={pendingOrder !== null}
                  onClick={() => void submitOrder({ kind: 'renewal' })}
                >
                  {pendingOrder?.kind === 'renewal'
                    ? t('Processing')
                    : t('Renew')}
                </Button>
              )}
            </div>
          )
        }
      >
        {subscriptionQuery.isPending && <LoadingState />}
        {subscriptionQuery.isError && (
          <ErrorState
            className='min-h-0'
            onRetry={() => void subscriptionQuery.refetch()}
          />
        )}
        {subscriptionQuery.isSuccess && !subscription && (
          <EmptyState title={t('No active subscription')} className='py-6' />
        )}
        {subscriptionQuery.isSuccess && subscription && (
          <dl className='grid grid-cols-2 gap-3 text-sm sm:grid-cols-3'>
            <div>
              <dt className='text-muted-foreground mb-1'>{t('Status')}</dt>
              <dd>
                <ArcoTag dot tone={activeSubscription ? 'success' : 'warning'}>
                  {t(subscription.status.toUpperCase())}
                </ArcoTag>
              </dd>
            </div>
            <div>
              <dt className='text-muted-foreground'>{t('Seats')}</dt>
              <dd className='text-lg font-semibold tabular-nums'>
                {formatNumber(subscription.seat_count, locale)}
              </dd>
            </div>
            <div className='col-span-2 sm:col-span-1'>
              <dt className='text-muted-foreground'>
                {t('Subscription ends')}
              </dt>
              <dd className='font-medium tabular-nums'>
                {formatTimestampToDate(subscription.end_time)}
              </dd>
            </div>
          </dl>
        )}
      </ArcoCard>
      <ArcoCard title={t('Add-on Packs')} bodyClassName='gap-4'>
        {packsQuery.isPending && <LoadingState />}
        {packsQuery.isError && (
          <ErrorState
            className='min-h-0'
            onRetry={() => void packsQuery.refetch()}
          />
        )}
        {packsQuery.isSuccess && packs.length === 0 && (
          <EmptyState title={t('No add-on packs available')} className='py-6' />
        )}
        {packs.length > 0 && (
          <>
            <p className='text-muted-foreground text-sm'>
              {t('Add-on quota never expires and cannot be refunded')}
            </p>
            {sharedPool && (
              <p className='text-sm font-medium'>
                {t('Add-on recipient is the team pool')}
              </p>
            )}
            {needsSeat && (
              <div className='space-y-2'>
                <Label htmlFor='pack-seat'>{t('Target seat')}</Label>
                <Select
                  items={seatOptions}
                  value={selectedSeat?.value ?? null}
                  onValueChange={setSeatId}
                  disabled={
                    pendingOrder !== null ||
                    seats.isError ||
                    seatOptions.length === 0
                  }
                >
                  <SelectTrigger id='pack-seat' className='w-full sm:max-w-64'>
                    <SelectValue placeholder={t('Select an active seat')} />
                  </SelectTrigger>
                  <SelectContent>
                    {seatOptions.map((seat) => (
                      <SelectItem key={seat.value} value={seat.value}>
                        {seat.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {seats.isPending && (
                  <p className='text-muted-foreground text-xs'>
                    {t('Loading')}
                  </p>
                )}
                {seats.isSuccess && seatOptions.length === 0 && (
                  <p className='text-muted-foreground text-xs'>
                    {t('No active seats available')}
                  </p>
                )}
                {seats.isError && (
                  <ErrorState
                    className='min-h-0'
                    onRetry={() => void seats.refetch()}
                  />
                )}
              </div>
            )}
            <ul className='divide-y rounded-sm border'>
              {packs.map((pack) => (
                <li
                  key={pack.id}
                  className='flex min-w-0 flex-wrap items-center justify-between gap-3 p-3'
                >
                  <div className='min-w-0 flex-1 [overflow-wrap:anywhere]'>
                    <div className='font-medium'>{pack.name}</div>
                    <div className='text-muted-foreground text-sm'>
                      {formatQuota(pack.quota)} ·{' '}
                      {formatCurrencyFromUSD(pack.price)}
                    </div>
                  </div>
                  {canManageBilling && (
                    <Button
                      size='sm'
                      disabled={
                        pendingOrder !== null ||
                        !activeSubscription ||
                        subscriptionQuery.isError ||
                        (!sharedPool && (!selectedSeat || seats.isError))
                      }
                      onClick={() => {
                        if (sharedPool || selectedSeat) {
                          void submitOrder({
                            kind: 'addon',
                            pack_id: pack.id,
                            ...(sharedPool
                              ? {}
                              : { seat_id: Number(selectedSeat?.value) }),
                          })
                        }
                      }}
                    >
                      {pendingOrder?.pack_id === pack.id
                        ? t('Processing')
                        : t('Buy')}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}
      </ArcoCard>
      <ArcoCard title={t('Orders')}>
        <TeamDataList
          rows={subscriptionQuery.data?.orders ?? []}
          columns={orderColumns}
          isPending={subscriptionQuery.isPending}
          isError={subscriptionQuery.isError}
          retry={() => void subscriptionQuery.refetch()}
        />
      </ArcoCard>
    </>
  )
}
