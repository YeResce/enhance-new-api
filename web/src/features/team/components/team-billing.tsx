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
import { useNavigate } from '@tanstack/react-router'
import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { StatusBadge } from '@/components/status-badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { TitledCard } from '@/components/ui/titled-card'
import { formatCurrencyFromUSD } from '@/lib/currency'
import { formatQuota } from '@/lib/format'
import { handleServerError } from '@/lib/handle-server-error'

import { createTeamOrder, getTeamSubscription, listTeamPacks } from '../api'
import type { TeamOrder, TeamPack, TeamSelfData } from '../types'

// Order kinds/statuses are stored as English identifiers; these maps point at
// the translation keys shown in the table.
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

interface Props {
  self: TeamSelfData
  onRefresh: () => void | Promise<void>
}

// TeamBilling renders the subscription, renewal, add-on packs and the order
// list (§10.2 账单). First phase pays from wallet balance only.
export function TeamBilling(props: Props) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [orders, setOrders] = useState<TeamOrder[]>([])
  const [subscription, setSubscription] = useState(props.self.subscription)
  const [packs, setPacks] = useState<TeamPack[]>([])
  const [packSeatId, setPackSeatId] = useState<number | null>(null)
  const [renewing, setRenewing] = useState(false)
  const [buyingPackId, setBuyingPackId] = useState<number | null>(null)

  const canManageBilling =
    props.self.member?.role === 'owner' ||
    (props.self.member?.capabilities ?? []).includes('manage_billing')

  const load = useCallback(async () => {
    try {
      const res = await getTeamSubscription()
      if (res.success && res.data) {
        setSubscription(res.data.subscription)
        setOrders(res.data.orders || [])
      }
      const packsRes = await listTeamPacks()
      if (packsRes.success && packsRes.data) {
        setPacks(packsRes.data.packs || [])
      }
    } catch (error) {
      handleServerError(error)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const openBill = async (tradeNo: string) => {
    await navigate({ to: '/bills/$billId', params: { billId: tradeNo } })
  }

  // Purchases create a pending bill; payment happens on the bill detail page.
  const handleRenew = async () => {
    setRenewing(true)
    try {
      const res = await createTeamOrder({ kind: 'renewal' })
      if (res.success && res.data?.trade_no) {
        await openBill(res.data.trade_no)
      } else {
        handleServerError(res, t('Renewal failed'))
      }
    } catch (error) {
      handleServerError(error, t('Renewal failed'))
    } finally {
      setRenewing(false)
    }
  }

  const handleBuyPack = async (pack: TeamPack) => {
    setBuyingPackId(pack.id)
    try {
      const res = await createTeamOrder({
        kind: 'addon',
        pack_id: pack.id,
        seat_id: packSeatId ?? undefined,
      })
      if (res.success && res.data?.trade_no) {
        await openBill(res.data.trade_no)
      } else {
        handleServerError(res, t('Purchase failed'))
      }
    } catch (error) {
      handleServerError(error, t('Purchase failed'))
    } finally {
      setBuyingPackId(null)
    }
  }

  return (
    <div className='flex flex-col gap-4'>
      <TitledCard
        title={t('Subscription')}
        icon={<span />}
        disableHoverEffect
        contentClassName='space-y-3'
      >
        <div className='text-muted-foreground flex flex-wrap items-center gap-x-6 gap-y-1 text-xs'>
          <span>
            {t('Status')}:{' '}
            <StatusBadge
              label={t((subscription?.status || 'NONE').toUpperCase())}
              variant={
                subscription?.status === 'active' ? 'success' : 'neutral'
              }
              copyable={false}
            />
          </span>
          <span>
            {t('Seats')}: {subscription?.seat_count ?? 0}
          </span>
          <span>
            {t('Subscription ends')}:{' '}
            {subscription
              ? new Date(subscription.end_time * 1000).toLocaleString()
              : '-'}
          </span>
        </div>
        {canManageBilling && subscription?.status === 'active' && (
          <div>
            <Button
              size='sm'
              disabled={renewing}
              onClick={() => void handleRenew()}
            >
              {renewing ? t('Processing') : t('Renew')}
            </Button>
          </div>
        )}
      </TitledCard>

      {packs.length > 0 && (
        <TitledCard
          title={t('Add-on Packs')}
          description={t('Add-on quota never expires and cannot be refunded')}
          icon={<span />}
          disableHoverEffect
          contentClassName='space-y-3'
        >
          <div className='grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3'>
            {packs.map((pack) => (
              <div key={pack.id} className='rounded-lg border p-3'>
                <div className='font-medium'>{pack.name}</div>
                <div className='text-muted-foreground mt-1 text-xs'>
                  {formatQuota(pack.quota)} ·{' '}
                  {formatCurrencyFromUSD(pack.price)}
                </div>
                <Button
                  size='sm'
                  className='mt-2 w-full'
                  disabled={!canManageBilling || buyingPackId !== null}
                  onClick={() => void handleBuyPack(pack)}
                >
                  {buyingPackId === pack.id ? t('Processing') : t('Buy')}
                </Button>
              </div>
            ))}
          </div>
          {!props.self.quota?.pool_cycle_granted && (
            <div className='space-y-1'>
              <Label htmlFor='pack-seat'>{t('Target seat ID')}</Label>
              <Input
                id='pack-seat'
                type='number'
                value={packSeatId ?? ''}
                onChange={(e) => setPackSeatId(Number(e.target.value) || null)}
                placeholder={t('Independent mode: a seat ID is required')}
              />
            </div>
          )}
        </TitledCard>
      )}

      <TitledCard
        title={t('Orders')}
        icon={<span />}
        disableHoverEffect
        contentClassName='space-y-3'
      >
        <div className='overflow-x-auto'>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('Trade No')}</TableHead>
                <TableHead>{t('Kind')}</TableHead>
                <TableHead>{t('Amount')}</TableHead>
                <TableHead>{t('Status')}</TableHead>
                <TableHead>{t('Time')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {orders.map((order) => (
                <TableRow key={order.id}>
                  <TableCell className='font-mono text-xs'>
                    {order.trade_no}
                  </TableCell>
                  <TableCell>
                    {t(TEAM_ORDER_KIND_LABELS[order.kind] ?? order.kind)}
                  </TableCell>
                  <TableCell>{formatCurrencyFromUSD(order.money)}</TableCell>
                  <TableCell>
                    <StatusBadge
                      label={t(
                        TEAM_ORDER_STATUS_LABELS[order.status] ?? order.status
                      )}
                      variant={
                        order.status === 'success' ? 'success' : 'neutral'
                      }
                      copyable={false}
                    />
                  </TableCell>
                  <TableCell>
                    {new Date(order.create_time * 1000).toLocaleString()}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </TitledCard>
    </div>
  )
}
