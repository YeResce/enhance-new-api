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
import type { TFunction } from 'i18next'
import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { PublicLayout } from '@/components/layout'
import { LoadingState } from '@/components/loading-state'
import { PageTransition } from '@/components/page-transition'
import { createSubscriptionBill } from '@/features/bills/api'
import { getServiceCatalog } from '@/features/service-catalog/api'
import { ServiceDisplayCard } from '@/features/service-catalog/components/service-display-card'
import type {
  PublicPersonalSubscription,
  PublicTeamService,
  ServiceCatalog,
  ServiceDisplayField,
} from '@/features/service-catalog/types'
import { formatDuration, formatResetPeriod } from '@/features/subscriptions/lib'
import { TeamPlanPurchaseDialog } from '@/features/team-plans/components/team-plan-purchase-dialog'
import { toIntlLocale } from '@/i18n/languages'
import { formatBillingCurrencyFromUSD } from '@/lib/currency'
import { formatQuota } from '@/lib/format'
import { handleServerError } from '@/lib/handle-server-error'
import { useAuthStore } from '@/stores/auth-store'

function personalFields(
  plan: PublicPersonalSubscription,
  t: TFunction
): ServiceDisplayField[] {
  const duration = formatDuration(
    {
      duration_unit: plan.duration_unit,
      duration_value: plan.duration_value,
      custom_seconds: plan.custom_seconds,
    },
    t
  )
  const resetPeriod = formatResetPeriod(
    {
      quota_reset_period: plan.quota_reset_period,
      quota_reset_custom_seconds: plan.quota_reset_custom_seconds,
    },
    t
  )
  const quota =
    plan.total_amount > 0 ? formatQuota(plan.total_amount) : t('Unlimited')
  return [
    { key: 'quota', label: t('Plan quota'), value: quota },
    { key: 'duration', label: t('Validity period'), value: duration },
    { key: 'reset_period', label: t('Quota reset period'), value: resetPeriod },
  ]
}

function teamFields(
  plan: PublicTeamService,
  t: (key: string) => string
): ServiceDisplayField[] {
  return [
    {
      key: 'quota_per_seat',
      label: t('Per-seat quota'),
      value: formatQuota(plan.quota_per_seat),
    },
    {
      key: 'duration_months',
      label: t('Duration'),
      value: `${plan.duration_months || 1} ${t('months')}`,
    },
    {
      key: 'min_seats',
      label: t('Minimum seats'),
      value: String(plan.min_seats || 1),
    },
    {
      key: 'max_seats',
      label: t('Maximum seats'),
      value: plan.max_seats > 0 ? String(plan.max_seats) : t('Unlimited'),
    },
    {
      key: 'shared_pool',
      label: t('Shared quota'),
      value: plan.shared_pool_enabled
        ? t('Shared quota pool')
        : t('Independent seat quota'),
    },
  ]
}

export function TeamPlans() {
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const authUser = useAuthStore((state) => state.auth.user)
  const [catalog, setCatalog] = useState<ServiceCatalog>({
    personal_subscriptions: [],
    team_services: [],
  })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [teamPurchaseOpen, setTeamPurchaseOpen] = useState(false)
  const [selectedTeamPlan, setSelectedTeamPlan] =
    useState<PublicTeamService | null>(null)
  const [openingSubscription, setOpeningSubscription] = useState(false)

  const fetchCatalog = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const response = await getServiceCatalog()
      if (response.success && response.data) {
        setCatalog(response.data)
      } else {
        setError(response.message || t('Failed to load subscription services'))
      }
    } catch (cause) {
      handleServerError(cause, t('Failed to load subscription services'))
      setError(t('Failed to load subscription services'))
    } finally {
      setLoading(false)
    }
  }, [t])

  useEffect(() => {
    void fetchCatalog()
  }, [fetchCatalog])

  const requireLogin = () => {
    if (authUser) return true
    void navigate({ href: '/sign-in?redirect=%2Fteam-plans' })
    return false
  }

  const openPersonalSubscription = async (planId: number) => {
    if (!requireLogin() || openingSubscription) return
    setOpeningSubscription(true)
    try {
      const response = await createSubscriptionBill(planId)
      const tradeNo = response.data?.trade_no
      if (!response.success || !tradeNo) {
        handleServerError(response, t('Failed to create bill'))
        return
      }
      await navigate({
        to: '/bills/$billId',
        params: { billId: tradeNo },
      })
    } catch (cause) {
      handleServerError(cause, t('Failed to create bill'))
    } finally {
      setOpeningSubscription(false)
    }
  }

  const openTeamPurchase = (plan: PublicTeamService) => {
    if (!requireLogin()) return
    setSelectedTeamPlan(plan)
    setTeamPurchaseOpen(true)
  }

  const personalCount = catalog.personal_subscriptions.length
  const teamCount = catalog.team_services.length
  const userQuota = Number(authUser?.quota || 0)
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const marketingDisplay = catalog.marketing_display ?? {
    enabled: true,
    modules: ['savings', 'highlights'] as const,
  }

  return (
    <PublicLayout showMainContainer={false}>
      <PageTransition className='mx-auto w-full max-w-[1440px] px-3 pt-16 pb-8 sm:px-6 sm:pt-24 sm:pb-16 xl:px-8'>
        <header className='mx-auto mb-16 max-w-3xl space-y-4 text-center'>
          <h1 className='text-4xl font-semibold tracking-tight sm:text-6xl'>
            {t('Subscription Services')}
          </h1>
          <p className='text-muted-foreground mx-auto max-w-2xl text-base leading-relaxed sm:text-lg'>
            {t('Browse personal subscriptions and team services')}
          </p>
        </header>

        {loading && <LoadingState />}
        {!loading && error && (
          <ErrorState description={error} onRetry={() => void fetchCatalog()} />
        )}
        {!loading && !error && personalCount + teamCount === 0 && (
          <EmptyState
            title={t('No subscription services available')}
            description={t('Subscription services have not been published yet')}
          />
        )}

        {!loading && !error && personalCount > 0 && (
          <section className='mb-16 space-y-6' aria-labelledby='personal-plans'>
            <h2
              id='personal-plans'
              className='text-2xl font-semibold tracking-tight'
            >
              {t('Personal Subscriptions')}
            </h2>
            <div className='grid grid-cols-[repeat(auto-fit,minmax(min(100%,280px),320px))] items-stretch justify-center gap-5'>
              {catalog.personal_subscriptions.map((plan) => {
                const fields = personalFields(plan, t)
                const duration =
                  fields.find((field) => field.key === 'duration')?.value || ''
                return (
                  <ServiceDisplayCard
                    key={`personal-${plan.id}`}
                    title={plan.title}
                    subtitle={plan.subtitle}
                    price={formatBillingCurrencyFromUSD(plan.price_amount, {
                      locale,
                    })}
                    terms={duration}
                    priceAmount={plan.price_amount}
                    unlimited={plan.total_amount <= 0}
                    marketingDisplay={marketingDisplay}
                    config={plan.display_config}
                    fields={fields}
                    purchaseLabel={
                      openingSubscription ? t('Loading...') : t('Subscribe Now')
                    }
                    purchaseDisabled={openingSubscription}
                    onPurchase={() => void openPersonalSubscription(plan.id)}
                  />
                )
              })}
            </div>
          </section>
        )}

        {!loading && !error && teamCount > 0 && (
          <section className='space-y-6' aria-labelledby='team-services'>
            <h2
              id='team-services'
              className='text-2xl font-semibold tracking-tight'
            >
              {t('Team Services')}
            </h2>
            <div className='grid grid-cols-[repeat(auto-fit,minmax(min(100%,280px),320px))] items-stretch justify-center gap-5'>
              {catalog.team_services.map((plan) => (
                <ServiceDisplayCard
                  key={`team-${plan.id}`}
                  title={plan.title}
                  subtitle={plan.subtitle}
                  price={formatBillingCurrencyFromUSD(plan.price_per_seat, {
                    locale,
                  })}
                  terms={`${t('seat')} / ${t('month')}`}
                  priceAmount={plan.price_per_seat}
                  unlimited={plan.quota_per_seat <= 0}
                  marketingDisplay={marketingDisplay}
                  config={plan.display_config}
                  fields={teamFields(plan, t)}
                  purchaseLabel={t('Subscribe Now')}
                  onPurchase={() => openTeamPurchase(plan)}
                />
              ))}
            </div>
          </section>
        )}

        <TeamPlanPurchaseDialog
          open={teamPurchaseOpen}
          onOpenChange={setTeamPurchaseOpen}
          plan={selectedTeamPlan}
          userQuota={userQuota}
        />
      </PageTransition>
    </PublicLayout>
  )
}
