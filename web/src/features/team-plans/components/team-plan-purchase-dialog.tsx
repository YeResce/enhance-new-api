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
import { Users } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { Dialog } from '@/components/dialog'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { createTeamOrder } from '@/features/team/api'
import { useSystemConfig } from '@/hooks/use-system-config'
import { formatQuota } from '@/lib/format'
import { handleServerError } from '@/lib/handle-server-error'
import { DEFAULT_CURRENCY_CONFIG } from '@/stores/system-config-store'

import { createTeam, getTeamSelf } from '../api'
import type { TeamPlanRecord, TeamSelfData } from '../types'

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  plan: TeamPlanRecord | null
  userQuota?: number
}

// TeamPlanPurchaseDialog creates a pending seat-purchase bill (first phase,
// §10.2). A caller without a team creates one inline; members without billing
// rights see a permission notice instead of the purchase form. The wallet is
// only charged after confirming payment on the bill detail page.
export function TeamPlanPurchaseDialog(props: Props) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { currency } = useSystemConfig()

  const [teamSelf, setTeamSelf] = useState<TeamSelfData | null>(null)
  const [selfLoading, setSelfLoading] = useState(false)
  const [teamName, setTeamName] = useState('')
  const [seats, setSeats] = useState(1)
  const [paying, setPaying] = useState(false)

  const quotaPerUnit =
    currency?.quotaPerUnit && currency.quotaPerUnit > 0
      ? currency.quotaPerUnit
      : DEFAULT_CURRENCY_CONFIG.quotaPerUnit

  useEffect(() => {
    if (!props.open) return
    setSeats(props.plan ? Math.max(1, props.plan.min_seats || 1) : 1)
    setTeamName('')
    const load = async () => {
      setSelfLoading(true)
      try {
        const res = await getTeamSelf()
        if (res.success) {
          setTeamSelf(res.data ?? null)
        } else {
          handleServerError(res, t('Failed to load team info'))
        }
      } catch (error) {
        handleServerError(error, t('Failed to load team info'))
        setTeamSelf(null)
      } finally {
        setSelfLoading(false)
      }
    }
    void load()
  }, [props.open, props.plan, t])

  const plan = props.plan
  if (!plan) return null

  const team = teamSelf?.team ?? null
  const member = teamSelf?.member ?? null
  const canManageBilling =
    member?.role === 'owner' ||
    (member?.capabilities ?? []).includes('manage_billing')
  const needsTeamCreation = !team
  const maxSeats =
    plan.max_seats > 0
      ? Math.max(1, plan.max_seats - (teamSelf?.subscription?.seat_count || 0))
      : Math.max(1, seats)
  const unitPrice = Number(plan.price_per_seat || 0)
  const totalPrice = (unitPrice * seats).toFixed(2)
  const balanceCost = Math.ceil(unitPrice * seats * quotaPerUnit)
  const userQuota = Math.max(0, Number(props.userQuota || 0))
  const insufficientBalance = userQuota < balanceCost

  const handlePay = async () => {
    if (needsTeamCreation && teamName.trim().length < 2) {
      toast.error(t('Team name must be 2-40 characters'))
      return
    }
    setPaying(true)
    try {
      if (needsTeamCreation) {
        const created = await createTeam({ name: teamName.trim() })
        if (!created.success) {
          handleServerError(created, t('Failed to create team'))
          return
        }
      }
      // Create the pending bill first; the wallet is charged only after the
      // user confirms payment on the bill detail page.
      const res = await createTeamOrder({
        kind: 'seat',
        plan_id: plan.id,
        seats,
      })
      if (res.success && res.data?.trade_no) {
        props.onOpenChange(false)
        await navigate({
          to: '/bills/$billId',
          params: { billId: res.data.trade_no },
        })
      } else {
        handleServerError(res, t('Purchase failed'))
      }
    } catch (error) {
      handleServerError(error, t('Purchase failed'))
    } finally {
      setPaying(false)
    }
  }

  return (
    <Dialog
      open={props.open}
      onOpenChange={props.onOpenChange}
      title={
        <>
          <Users className='h-5 w-5' />
          {t('Purchase Team Seats')}
        </>
      }
      contentClassName='max-sm:w-[calc(100vw-1.5rem)] sm:max-w-md'
      titleClassName='flex items-center gap-2'
      contentHeight='auto'
      bodyClassName='space-y-4'
    >
      <div className='space-y-3 sm:space-y-4'>
        {needsTeamCreation ? (
          <div className='space-y-2'>
            <Label htmlFor='team-name'>{t('Team Name')}</Label>
            <Input
              id='team-name'
              value={teamName}
              maxLength={40}
              placeholder={t('2-40 characters')}
              onChange={(e) => setTeamName(e.target.value)}
            />
            <p className='text-muted-foreground text-xs'>
              {t('A team will be created as the billing subject for the seats')}
            </p>
          </div>
        ) : (
          <div className='bg-muted/50 rounded-lg border p-3'>
            <div className='flex justify-between text-sm'>
              <span className='text-muted-foreground'>{t('Team')}</span>
              <span className='font-medium'>{team?.name}</span>
            </div>
            {!canManageBilling && (
              <Alert className='mt-2'>
                <AlertDescription>
                  {t(
                    'Only the team owner or billing managers can purchase seats'
                  )}
                </AlertDescription>
              </Alert>
            )}
          </div>
        )}

        <div className='space-y-2'>
          <Label htmlFor='team-seats'>{t('Seats')}</Label>
          <Input
            id='team-seats'
            type='number'
            min={plan.min_seats || 1}
            max={plan.max_seats > 0 ? plan.max_seats : undefined}
            value={seats}
            disabled={!needsTeamCreation && !canManageBilling}
            onChange={(e) => {
              const next = Math.max(
                plan.min_seats || 1,
                Number(e.target.value) || 1
              )
              setSeats(Math.min(next, maxSeats))
            }}
          />
          <p className='text-muted-foreground text-xs'>
            {t('Per-seat quota')}: {formatQuota(plan.quota_per_seat)} ·{' '}
            {t('Per-seat price')}: ${unitPrice.toFixed(2)}
            {plan.shared_pool_enabled
              ? ` · ${t('Shared quota pool')}`
              : ` · ${t('Independent seat quota')}`}
          </p>
        </div>

        <div className='bg-muted/50 flex items-center justify-between rounded-lg border p-3'>
          <span className='text-muted-foreground text-sm'>{t('Total')}</span>
          <span className='text-primary text-lg font-bold'>${totalPrice}</span>
        </div>

        {insufficientBalance && (
          <Alert>
            <AlertDescription>{t('Insufficient balance')}</AlertDescription>
          </Alert>
        )}

        <Button
          className='w-full'
          disabled={
            paying || selfLoading || (!needsTeamCreation && !canManageBilling)
          }
          onClick={() => void handlePay()}
        >
          {paying ? t('Processing') : t('Continue to Payment')}
        </Button>
      </div>
    </Dialog>
  )
}
