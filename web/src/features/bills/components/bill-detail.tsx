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
import { RefreshCw, Wrench } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/confirm-dialog'
import { ErrorState } from '@/components/error-state'
import { SectionPageLayout } from '@/components/layout'
import { LoadingState } from '@/components/loading-state'
import { Alert, AlertDescription } from '@/components/ui/alert'
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@/components/ui/breadcrumb'
import { Button } from '@/components/ui/button'
import { TitledCard } from '@/components/ui/titled-card'
import { useTopupInfo } from '@/features/wallet/hooks'
import { useIsAdmin } from '@/hooks/use-admin'
import { getSelf } from '@/lib/api'
import { handleServerError } from '@/lib/handle-server-error'
import {
  createServerError,
  getServerErrorMessage,
} from '@/lib/server-error-message'
import { cn } from '@/lib/utils'

import { completeTopUpOrder, getBill } from '../api'
import { BILL_ERROR_MESSAGES } from '../constants'
import { BILL_KIND, BILL_STATUS } from '../types'
import { BillPaymentPanel } from './bill-payment-panel'
import { BillPlanCard } from './bill-plan-card'
import { BillSummaryCard } from './bill-summary-card'

export type BillPaymentStatus = 'success' | 'pending' | 'fail' | 'cancel'

interface BillDetailPageProps {
  billId: string
  paymentStatus?: BillPaymentStatus
}

export function BillDetailPage(props: BillDetailPageProps) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const isAdmin = useIsAdmin()
  const { topupInfo } = useTopupInfo()
  const [confirmComplete, setConfirmComplete] = useState(false)
  const [completing, setCompleting] = useState(false)

  const billQuery = useQuery({
    queryKey: ['bill', props.billId, isAdmin ? 'admin' : 'self'],
    queryFn: async () => {
      const response = await getBill(props.billId, { all: isAdmin })
      if (!response.success || !response.data) {
        throw createServerError(
          response,
          t(BILL_ERROR_MESSAGES.DETAIL_LOAD_FAILED)
        )
      }
      return response.data
    },
    refetchInterval: (query) =>
      query.state.data?.status === BILL_STATUS.PENDING ? 5000 : false,
  })

  const bill = billQuery.data
  const payable = !!bill?.payable
  const unpaidReason = bill?.purchase_limit_reached
    ? t('Purchase limit reached')
    : t('This bill cannot be paid')

  const selfQuery = useQuery({
    queryKey: ['bill', 'self-quota'],
    queryFn: async () => {
      const response = await getSelf()
      return Number(response?.data?.quota ?? 0)
    },
    enabled: payable,
  })

  const refresh = () => {
    void billQuery.refetch()
  }

  const handlePaid = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['bill', props.billId] }),
      queryClient.invalidateQueries({ queryKey: ['bill', 'self-quota'] }),
    ])
  }

  const handleComplete = async () => {
    setCompleting(true)
    try {
      const response = await completeTopUpOrder(props.billId)
      if (response.success) {
        toast.success(t('Order completed successfully'))
        setConfirmComplete(false)
        await handlePaid()
        return
      }
      handleServerError(response, t(BILL_ERROR_MESSAGES.COMPLETE_FAILED))
    } catch (error) {
      handleServerError(error, t(BILL_ERROR_MESSAGES.COMPLETE_FAILED))
    } finally {
      setCompleting(false)
    }
  }

  const dismissPaymentNotice = () => {
    void navigate({
      to: '/bills/$billId',
      params: { billId: props.billId },
      search: {},
    })
  }

  let paymentNotice: { title: string; description: string } | null = null
  if (props.paymentStatus === 'success') {
    paymentNotice = {
      title: t('Payment received'),
      description: t('The bill will update once the payment is confirmed.'),
    }
  } else if (props.paymentStatus === 'pending') {
    paymentNotice = {
      title: t('Payment pending'),
      description: t(
        'This page refreshes automatically while the payment is confirmed.'
      ),
    }
  } else if (
    props.paymentStatus === 'fail' ||
    props.paymentStatus === 'cancel'
  ) {
    paymentNotice = {
      title: t('Payment was not completed'),
      description: t('You can try again from this bill.'),
    }
  }

  let content: ReactNode
  if (billQuery.isPending) {
    content = <LoadingState />
  } else if (billQuery.isError || !bill) {
    content = (
      <ErrorState
        description={getServerErrorMessage(
          billQuery.error,
          t(BILL_ERROR_MESSAGES.DETAIL_LOAD_FAILED)
        )}
        onRetry={refresh}
        action={
          <Button variant='outline' size='sm' render={<Link to='/bills' />}>
            {t('Bills')}
          </Button>
        }
      />
    )
  } else {
    content = (
      <div className='mx-auto grid w-full max-w-6xl gap-4 xl:grid-cols-[minmax(0,1.15fr)_minmax(340px,0.85fr)] xl:items-start'>
        <div className='space-y-4'>
          {paymentNotice && (
            <Alert>
              <AlertDescription>
                <div className='flex flex-wrap items-center justify-between gap-2'>
                  <span>
                    <span className='font-medium'>{paymentNotice.title}</span>
                    {' · '}
                    {paymentNotice.description}
                  </span>
                  <Button
                    variant='ghost'
                    size='sm'
                    onClick={dismissPaymentNotice}
                  >
                    {t('Dismiss')}
                  </Button>
                </div>
              </AlertDescription>
            </Alert>
          )}
          <BillSummaryCard bill={bill} />
          {bill.kind === BILL_KIND.SUBSCRIPTION && bill.plan ? (
            <BillPlanCard plan={bill.plan} />
          ) : null}
        </div>

        <div className='space-y-4'>
          {payable ? (
            <BillPaymentPanel
              bill={bill}
              topupInfo={topupInfo}
              userQuota={selfQuery.data ?? 0}
              onChanged={handlePaid}
            />
          ) : null}

          {bill.kind === BILL_KIND.SUBSCRIPTION &&
          bill.status === BILL_STATUS.PENDING &&
          !payable ? (
            <Alert variant='destructive'>
              <AlertDescription>{unpaidReason}</AlertDescription>
            </Alert>
          ) : null}

          {isAdmin &&
          bill.kind === BILL_KIND.WALLET_TOPUP &&
          bill.status === BILL_STATUS.PENDING ? (
            <TitledCard
              title={t('Actions')}
              icon={<Wrench className='size-4' />}
              iconTone='neutral'
              disableHoverEffect
            >
              <Button
                variant='outline'
                onClick={() => setConfirmComplete(true)}
                disabled={completing}
              >
                {t('Complete Order')}
              </Button>
            </TitledCard>
          ) : null}
        </div>
      </div>
    )
  }

  return (
    <SectionPageLayout>
      <SectionPageLayout.Breadcrumb>
        <Breadcrumb>
          <BreadcrumbList>
            <BreadcrumbItem>
              <BreadcrumbLink render={<Link to='/bills' />}>
                {t('Bills')}
              </BreadcrumbLink>
            </BreadcrumbItem>
            <BreadcrumbSeparator />
            <BreadcrumbItem>
              <BreadcrumbPage>{t('Bill Details')}</BreadcrumbPage>
            </BreadcrumbItem>
          </BreadcrumbList>
        </Breadcrumb>
      </SectionPageLayout.Breadcrumb>
      <SectionPageLayout.Title>{t('Bill Details')}</SectionPageLayout.Title>
      <SectionPageLayout.Actions>
        <Button
          variant='outline'
          size='sm'
          onClick={refresh}
          disabled={billQuery.isFetching}
        >
          <RefreshCw
            className={cn('size-4', billQuery.isFetching && 'animate-spin')}
          />
          {t('Refresh')}
        </Button>
      </SectionPageLayout.Actions>
      <SectionPageLayout.Content>{content}</SectionPageLayout.Content>

      <ConfirmDialog
        open={confirmComplete}
        onOpenChange={setConfirmComplete}
        title={t('Complete Order')}
        desc={t(
          'Are you sure you want to manually complete this order? The user will be credited with the corresponding quota.'
        )}
        confirmText={t('Confirm')}
        isLoading={completing}
        handleConfirm={() => void handleComplete()}
      />
    </SectionPageLayout>
  )
}
