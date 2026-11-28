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
import { CreditCard, Loader2 } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/confirm-dialog'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Combobox } from '@/components/ui/combobox'
import { Separator } from '@/components/ui/separator'
import { TitledCard } from '@/components/ui/titled-card'
import type { PaymentMethod, TopupInfo } from '@/features/wallet/types'
import { toIntlLocale } from '@/i18n/languages'
import { formatBillingCurrencyFromUSD } from '@/lib/currency'
import { formatQuota, formatTimestampToDate } from '@/lib/format'
import { handleServerError } from '@/lib/handle-server-error'

import { cancelBill, payBill } from '../api'
import { BILL_ERROR_MESSAGES } from '../constants'
import { getBillPaymentMethodLabel } from '../lib/bill'
import {
  BILL_KIND,
  BILL_PAY_METHOD,
  type BillDetail,
  type BillPayMethod,
  type BillPaymentInstruction,
} from '../types'

interface BillPaymentPanelProps {
  bill: BillDetail
  topupInfo: TopupInfo | null
  userQuota: number
  onChanged: () => void | Promise<void>
}

function epayMethodsOf(methods: PaymentMethod[] | undefined): PaymentMethod[] {
  return (methods ?? []).filter(
    (method) =>
      method?.type && method.type !== 'stripe' && method.type !== 'creem'
  )
}

function executePaymentInstruction(
  instruction: BillPaymentInstruction
): boolean {
  if (instruction.kind === 'redirect' && instruction.url) {
    if (instruction.new_tab) {
      window.open(instruction.url, '_blank')
    } else {
      // In-tab redirect (not window.open): the user-gesture context is lost
      // across the await, so a popup would be blocked.
      window.location.href = instruction.url
    }
    return true
  }

  if (instruction.kind === 'form' && instruction.action) {
    const form = document.createElement('form')
    form.action = instruction.action
    form.method = 'POST'
    const isSafari =
      typeof navigator !== 'undefined' &&
      /^((?!chrome|android).)*safari/i.test(navigator.userAgent)
    if (!isSafari) {
      form.target = '_blank'
    }
    Object.entries(instruction.fields ?? {}).forEach(([key, value]) => {
      const input = document.createElement('input')
      input.type = 'hidden'
      input.name = key
      input.value = value
      form.appendChild(input)
    })
    document.body.appendChild(form)
    form.submit()
    document.body.removeChild(form)
    return true
  }

  return false
}

export function BillPaymentPanel(props: BillPaymentPanelProps) {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const plan = props.bill.plan
  const isSubscription = props.bill.kind === BILL_KIND.SUBSCRIPTION
  const isTopUp = props.bill.kind === BILL_KIND.WALLET_TOPUP

  const [selectedEpayMethod, setSelectedEpayMethod] = useState('')
  const [payingMethod, setPayingMethod] = useState<string | null>(null)
  const [confirmCancelOpen, setConfirmCancelOpen] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [nowSeconds, setNowSeconds] = useState(() =>
    Math.floor(Date.now() / 1000)
  )

  const expiresAt = props.bill.expires_at || 0
  useEffect(() => {
    if (expiresAt <= 0) return
    setNowSeconds(Math.floor(Date.now() / 1000))
    const timer = window.setInterval(
      () => setNowSeconds(Math.floor(Date.now() / 1000)),
      1000
    )
    return () => window.clearInterval(timer)
  }, [expiresAt])

  const payMethods = props.topupInfo?.pay_methods
  useEffect(() => {
    const methods = epayMethodsOf(payMethods)
    setSelectedEpayMethod(methods.length > 0 ? methods[0].type : '')
  }, [payMethods])

  if (isSubscription && !plan) return null

  const remainingSeconds =
    expiresAt > 0 ? Math.max(0, expiresAt - nowSeconds) : 0
  const paymentExpired = expiresAt > 0 && remainingSeconds <= 0
  const countdown = `${String(Math.floor(remainingSeconds / 60)).padStart(2, '0')}:${String(remainingSeconds % 60).padStart(2, '0')}`

  const allowBalancePay = props.bill.allow_balance_pay
  const insufficientBalance = props.userQuota < props.bill.balance_cost
  const limitReached = props.bill.purchase_limit_reached
  const disabled = payingMethod !== null || limitReached || paymentExpired

  const pay = async (method: BillPayMethod, paymentMethod?: string) => {
    setPayingMethod(method)
    try {
      const response = await payBill(props.bill.trade_no, {
        method,
        payment_method: paymentMethod,
      })
      if (!response.success || !response.data) {
        handleServerError(response, t(BILL_ERROR_MESSAGES.PAY_FAILED))
        return
      }

      const instruction = response.data
      if (instruction.kind === 'completed') {
        toast.success(
          isSubscription
            ? t('Subscription purchased successfully')
            : t('Payment completed')
        )
        await props.onChanged()
        return
      }

      if (executePaymentInstruction(instruction)) {
        toast.success(
          instruction.kind === 'form'
            ? t('Payment initiated')
            : t('Redirecting to payment page...')
        )
      }
    } catch (error) {
      handleServerError(error, t(BILL_ERROR_MESSAGES.PAY_FAILED))
    } finally {
      setPayingMethod(null)
    }
  }

  const handleCancel = async () => {
    setCancelling(true)
    try {
      const response = await cancelBill(props.bill.trade_no)
      if (!response.success) {
        handleServerError(response, t(BILL_ERROR_MESSAGES.CANCEL_FAILED))
        return
      }
      setConfirmCancelOpen(false)
      toast.success(t('Bill cancelled'))
      await props.onChanged()
    } catch (error) {
      handleServerError(error, t(BILL_ERROR_MESSAGES.CANCEL_FAILED))
    } finally {
      setCancelling(false)
    }
  }

  const renderSpinner = (method: BillPayMethod) =>
    payingMethod === method ? (
      <Loader2 className='size-4 animate-spin' aria-hidden='true' />
    ) : null

  const amountRow = (
    <div className='flex items-center justify-between'>
      <span className='text-sm font-medium'>{t('Amount Due')}</span>
      <span className='text-primary text-xl font-bold'>
        {formatBillingCurrencyFromUSD(props.bill.money, { locale })}
      </span>
    </div>
  )

  const cancelSection = !paymentExpired ? (
    <>
      <Separator />
      <Button
        variant='outline'
        className='w-full'
        onClick={() => setConfirmCancelOpen(true)}
        disabled={payingMethod !== null || cancelling}
      >
        {t('Cancel bill')}
      </Button>
    </>
  ) : null

  let body: ReactNode
  if (isTopUp) {
    body = (
      <>
        {amountRow}
        <div className='space-y-2 rounded-lg border p-3'>
          <div className='flex items-center justify-between gap-2 text-xs'>
            <span className='text-muted-foreground'>{t('Payment Method')}</span>
            <span className='font-medium'>
              {getBillPaymentMethodLabel(
                props.bill.payment_method,
                props.bill.payment_provider,
                t
              )}
            </span>
          </div>
        </div>
        <Button
          className='w-full'
          onClick={() => void pay(BILL_PAY_METHOD.TOPUP)}
          disabled={payingMethod !== null}
        >
          {renderSpinner(BILL_PAY_METHOD.TOPUP)}
          {t('Continue to Payment')}
        </Button>
      </>
    )
  } else if (!isSubscription) {
    body = (
      <>
        {amountRow}
        <div className='space-y-2 rounded-lg border p-3'>
          <div className='flex items-center justify-between gap-2 text-xs'>
            <span className='text-muted-foreground'>{t('Required')}</span>
            <span className='font-mono'>
              {formatQuota(props.bill.balance_cost)}
            </span>
          </div>
          <div className='flex items-center justify-between gap-2 text-xs'>
            <span className='text-muted-foreground'>{t('Available')}</span>
            <span className='font-mono'>{formatQuota(props.userQuota)}</span>
          </div>
          {insufficientBalance && (
            <Alert variant='destructive'>
              <AlertDescription>{t('Insufficient balance')}</AlertDescription>
            </Alert>
          )}
        </div>
        <Button
          className='w-full'
          onClick={() => void pay(BILL_PAY_METHOD.BALANCE)}
          disabled={payingMethod !== null || insufficientBalance}
        >
          {renderSpinner(BILL_PAY_METHOD.BALANCE)}
          {t('Pay with Balance')}
        </Button>
      </>
    )
  } else {
    const epayMethods = epayMethodsOf(payMethods)
    const hasStripe =
      !!props.topupInfo?.enable_stripe_topup && !!plan?.stripe_price_id
    const hasCreem =
      !!props.topupInfo?.enable_creem_topup && !!plan?.creem_product_id
    const hasWaffoPancake =
      !!props.topupInfo?.enable_waffo_pancake_topup &&
      !!plan?.waffo_pancake_product_id
    const hasEpay =
      !!props.topupInfo?.enable_online_topup && epayMethods.length > 0
    const hasAnyOnlinePayment =
      hasStripe || hasCreem || hasWaffoPancake || hasEpay

    body = (
      <>
        {amountRow}

        {expiresAt > 0 && (
          <Alert variant={paymentExpired ? 'destructive' : 'default'}>
            <AlertDescription>
              {paymentExpired ? (
                t('This bill has expired. Please create a new one.')
              ) : (
                <span className='flex flex-wrap items-center justify-between gap-2'>
                  <span>
                    {t('Pay before {{time}}', {
                      time: formatTimestampToDate(expiresAt),
                    })}
                  </span>
                  <span className='font-mono font-medium'>{countdown}</span>
                </span>
              )}
            </AlertDescription>
          </Alert>
        )}

        <Separator />

        <div className='space-y-2 rounded-lg border p-3'>
          <div className='flex items-center justify-between gap-2 text-xs'>
            <span className='text-muted-foreground'>{t('Required')}</span>
            <span className='font-mono'>
              {formatQuota(props.bill.balance_cost)}
            </span>
          </div>
          <div className='flex items-center justify-between gap-2 text-xs'>
            <span className='text-muted-foreground'>{t('Available')}</span>
            <span className='font-mono'>{formatQuota(props.userQuota)}</span>
          </div>
          {!allowBalancePay ? (
            <Alert variant='destructive'>
              <AlertDescription>
                {t('This plan does not allow balance redemption')}
              </AlertDescription>
            </Alert>
          ) : (
            insufficientBalance && (
              <Alert variant='destructive'>
                <AlertDescription>{t('Insufficient balance')}</AlertDescription>
              </Alert>
            )
          )}
          <Button
            variant='outline'
            className='w-full'
            onClick={() => void pay(BILL_PAY_METHOD.BALANCE)}
            disabled={
              disabled ||
              !allowBalancePay ||
              insufficientBalance ||
              limitReached
            }
          >
            {renderSpinner(BILL_PAY_METHOD.BALANCE)}
            {t('Pay with Balance')}
          </Button>
        </div>

        {limitReached && (
          <Alert variant='destructive'>
            <AlertDescription>{t('Purchase limit reached')}</AlertDescription>
          </Alert>
        )}

        {hasAnyOnlinePayment && (
          <div className='space-y-3'>
            <p className='text-muted-foreground text-xs'>
              {t('Select payment method')}
            </p>
            {(hasStripe || hasCreem || hasWaffoPancake) && (
              <div className='grid grid-cols-2 gap-2 sm:flex'>
                {hasStripe && (
                  <Button
                    variant='outline'
                    className='flex-1'
                    onClick={() => void pay(BILL_PAY_METHOD.STRIPE)}
                    disabled={disabled}
                  >
                    {renderSpinner(BILL_PAY_METHOD.STRIPE)}
                    Stripe
                  </Button>
                )}
                {hasCreem && (
                  <Button
                    variant='outline'
                    className='flex-1'
                    onClick={() => void pay(BILL_PAY_METHOD.CREEM)}
                    disabled={disabled}
                  >
                    {renderSpinner(BILL_PAY_METHOD.CREEM)}
                    Creem
                  </Button>
                )}
                {hasWaffoPancake && (
                  <Button
                    variant='outline'
                    className='flex-1'
                    onClick={() => void pay(BILL_PAY_METHOD.WAFFO_PANCAKE)}
                    disabled={disabled}
                  >
                    {renderSpinner(BILL_PAY_METHOD.WAFFO_PANCAKE)}
                    Waffo Pancake
                  </Button>
                )}
              </div>
            )}
            {hasEpay && (
              <div className='grid grid-cols-[minmax(0,1fr)_auto] gap-2'>
                <Combobox
                  options={epayMethods.map((method) => ({
                    value: method.type,
                    label: method.name || method.type,
                  }))}
                  value={selectedEpayMethod}
                  onValueChange={(value) =>
                    value !== null && setSelectedEpayMethod(value)
                  }
                  disabled={limitReached || paymentExpired}
                  className='flex-1'
                />
                <Button
                  onClick={() =>
                    void pay(BILL_PAY_METHOD.EPAY, selectedEpayMethod)
                  }
                  disabled={disabled || !selectedEpayMethod}
                >
                  {renderSpinner(BILL_PAY_METHOD.EPAY)}
                  {t('Pay')}
                </Button>
              </div>
            )}
          </div>
        )}
      </>
    )
  }

  return (
    <>
      <TitledCard
        title={t('Confirm Payment')}
        description={isSubscription ? t('Select payment method') : undefined}
        icon={<CreditCard className='size-4' />}
        iconTone='success'
        disableHoverEffect
        contentClassName='space-y-4'
      >
        {body}
        {cancelSection}
      </TitledCard>

      <ConfirmDialog
        open={confirmCancelOpen}
        onOpenChange={setConfirmCancelOpen}
        title={t('Cancel bill')}
        desc={t('This bill will be closed and can no longer be paid.')}
        confirmText={t('Confirm')}
        destructive
        isLoading={cancelling}
        handleConfirm={() => void handleCancel()}
      />
    </>
  )
}
