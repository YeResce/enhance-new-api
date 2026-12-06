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
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/confirm-dialog'
import { StatusBadge } from '@/components/status-badge'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import {
  SecureVerificationDialog,
  useSecureVerification,
} from '@/features/auth/secure-verification'
import { useCopyToClipboard } from '@/hooks/use-copy-to-clipboard'
import { formatQuota, formatTimestampToDate } from '@/lib/format'
import { handleServerError } from '@/lib/handle-server-error'
import { requireServerSuccess } from '@/lib/server-error-message'

import { manageSubscriptionKey } from '../api'
import type { UserSubscription } from '../types'

export function MySubscriptionCard(props: {
  subscription: UserSubscription
  planTitle?: string
  active: boolean
  independentBilling?: boolean
}) {
  const { t } = useTranslation()
  const { id, status, end_time, next_reset_time } = props.subscription
  const used = Number(props.subscription.amount_used || 0)
  const total = Number(props.subscription.amount_total || 0)
  const now = Date.now() / 1000
  const isActive = props.active && status === 'active' && end_time >= now
  const isCancelled = status === 'cancelled'
  const daysRemaining = Math.max(0, Math.ceil((end_time - now) / 86400))
  const hasLimit = total > 0
  const remaining = hasLimit ? Math.max(0, total - used) : 0
  const usedPercent = hasLimit ? Math.round((used / total) * 100) : 0

  let statusLabel = t('Expired')
  let endLabel = t('Expired at')
  if (isActive) {
    statusLabel = t('Active')
    endLabel = t('Expires at')
  } else if (isCancelled) {
    statusLabel = t('Cancelled')
    endLabel = t('Cancelled at')
  }

  const reference = `${t('Subscription')} #${id}`
  return (
    <article className='bg-background min-w-0 space-y-3 rounded-md border p-3 sm:p-4'>
      <header className='flex flex-wrap items-start gap-x-3 gap-y-2'>
        <div className='min-w-0 flex-1 basis-36'>
          <h4 className='text-base font-semibold wrap-anywhere'>
            {props.planTitle || reference}
          </h4>
          {props.planTitle && (
            <p className='text-muted-foreground text-xs'>{reference}</p>
          )}
        </div>
        <StatusBadge
          label={statusLabel}
          variant={isActive ? 'success' : 'neutral'}
          copyable={false}
        />
      </header>

      <div className='bg-muted/45 space-y-2 rounded-sm p-3'>
        <dl className='flex flex-wrap items-start gap-x-5 gap-y-2'>
          <div className='min-w-0 grow basis-36'>
            <dt className='text-muted-foreground text-sm'>
              {t('Remaining quota')}
            </dt>
            <dd className='text-lg font-semibold wrap-anywhere tabular-nums'>
              {hasLimit ? (
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <span
                        tabIndex={0}
                        className='focus-visible:ring-ring cursor-help rounded-sm focus-visible:ring-2'
                      />
                    }
                  >
                    {formatQuota(remaining)}
                  </TooltipTrigger>
                  <TooltipContent>
                    {t('Raw Quota')}: {used}/{total} · {t('Remaining')}{' '}
                    {remaining}
                  </TooltipContent>
                </Tooltip>
              ) : (
                t('Unlimited')
              )}
            </dd>
          </div>
          {hasLimit && (
            <>
              <div className='min-w-0'>
                <dt className='text-muted-foreground text-sm'>
                  {t('Used Quota')}
                </dt>
                <dd className='font-medium wrap-anywhere tabular-nums'>
                  {formatQuota(used)}
                </dd>
              </div>
              <div className='min-w-0'>
                <dt className='text-muted-foreground text-sm'>
                  {t('Total Quota')}
                </dt>
                <dd className='font-medium wrap-anywhere tabular-nums'>
                  {formatQuota(total)}
                </dd>
              </div>
            </>
          )}
        </dl>
        {hasLimit && (
          <div className='space-y-1'>
            <p className='text-muted-foreground text-right text-xs tabular-nums'>
              {t('Used')} {usedPercent}%
            </p>
            {isActive && (
              <Progress
                aria-label={t('Quota used')}
                aria-valuetext={`${usedPercent}%`}
                value={Math.max(0, Math.min(usedPercent, 100))}
                className='[&_[data-slot=progress-track]]:bg-border'
              />
            )}
          </div>
        )}
      </div>

      <dl className='flex flex-wrap gap-x-6 gap-y-2 text-sm'>
        <div className='min-w-0'>
          <dt className='text-muted-foreground'>{endLabel}</dt>
          <dd className='flex flex-wrap items-baseline gap-x-2 tabular-nums'>
            <span>{formatTimestampToDate(end_time)}</span>
            {isActive && (
              <span className='text-muted-foreground text-xs'>
                {t('{{count}} days remaining', { count: daysRemaining })}
              </span>
            )}
          </dd>
        </div>
        {isActive && next_reset_time != null && next_reset_time > 0 && (
          <div className='min-w-0'>
            <dt className='text-muted-foreground'>{t('Next reset')}</dt>
            <dd className='tabular-nums'>
              {formatTimestampToDate(next_reset_time)}
            </dd>
          </div>
        )}
      </dl>
      {isActive && props.independentBilling && (
        <SubscriptionKeyActions subscriptionId={id} />
      )}
    </article>
  )
}

function SubscriptionKeyActions(props: { subscriptionId: number }) {
  const { t } = useTranslation()
  const verification = useSecureVerification()
  const { copyToClipboard } = useCopyToClipboard()
  const [confirmReset, setConfirmReset] = useState(false)
  const [pending, setPending] = useState(false)

  const manageKey = async (reset: boolean) => {
    setConfirmReset(false)
    setPending(true)
    try {
      const proof = await verification.requestVerification({
        scope: reset ? 'subscription_key.reset' : 'subscription_key.read',
        context: { subscription_id: props.subscriptionId },
      })
      if (!proof) return
      const result = requireServerSuccess(
        await manageSubscriptionKey(
          props.subscriptionId,
          proof.proof_token,
          reset
        )
      )
      if (reset) {
        toast.success(t('Subscription API key reset'))
      } else if (result.data?.key) {
        await copyToClipboard(result.data.key)
      }
    } catch (error) {
      handleServerError(error)
    } finally {
      setPending(false)
    }
  }

  return (
    <div className='flex flex-wrap gap-2'>
      <Button
        variant='outline'
        size='sm'
        disabled={pending}
        onClick={() => void manageKey(false)}
      >
        {t('Copy subscription API key')}
      </Button>
      <Button
        variant='outline'
        size='sm'
        disabled={pending}
        onClick={() => setConfirmReset(true)}
      >
        {t('Reset subscription API key')}
      </Button>
      <ConfirmDialog
        open={confirmReset}
        onOpenChange={setConfirmReset}
        title={t('Reset subscription API key')}
        desc={t(
          'The current API key will stop working immediately after reset.'
        )}
        confirmText={t('Reset')}
        handleConfirm={() => void manageKey(true)}
        destructive
      />
      <SecureVerificationDialog {...verification.dialogProps} />
    </div>
  )
}
