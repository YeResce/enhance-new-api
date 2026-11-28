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
import { Check, Sparkles } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { PublicLayout } from '@/components/layout'
import { LoadingState } from '@/components/loading-state'
import { PageTransition } from '@/components/page-transition'
import { StatusBadge } from '@/components/status-badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Separator } from '@/components/ui/separator'
import { formatQuota } from '@/lib/format'
import { handleServerError } from '@/lib/handle-server-error'
import { useAuthStore } from '@/stores/auth-store'

import { getTeamPlans } from './api'
import { TeamPlanPurchaseDialog } from './components/team-plan-purchase-dialog'
import type { TeamPlanRecord } from './types'

function parseGroupRatios(raw: string | undefined): [string, number][] {
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw) as Record<string, number>
    return Object.entries(parsed)
  } catch {
    return []
  }
}

function parseAllowedModels(raw: string | undefined): string[] {
  if (!raw) return []
  try {
    return JSON.parse(raw) as string[]
  } catch {
    return []
  }
}

export function TeamPlans() {
  const { t } = useTranslation()
  const { auth } = useAuthStore()

  const [plans, setPlans] = useState<TeamPlanRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [purchaseOpen, setPurchaseOpen] = useState(false)
  const [selectedPlan, setSelectedPlan] = useState<TeamPlanRecord | null>(null)

  const fetchPlans = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await getTeamPlans()
      if (res.success) {
        setPlans(res.data || [])
      } else {
        setError(res.message || t('Failed to load subscription services'))
      }
    } catch (e) {
      handleServerError(e, t('Failed to load subscription services'))
      setError(t('Failed to load subscription services'))
    } finally {
      setLoading(false)
    }
  }, [t])

  useEffect(() => {
    void fetchPlans()
  }, [fetchPlans])

  const userQuota = Number(auth.user?.quota || 0)

  return (
    <PublicLayout showMainContainer={false}>
      <PageTransition className='mx-auto w-full max-w-[1280px] px-3 pt-16 pb-8 sm:px-6 sm:pt-20 sm:pb-10 xl:px-8'>
        <header className='mb-6 space-y-2'>
          <h1 className='text-2xl font-bold'>{t('Subscription Services')}</h1>
          <p className='text-muted-foreground max-w-3xl text-sm'>
            {t(
              'Teams get their own quota account, keys and usage, isolated from the personal wallet'
            )}
          </p>
        </header>

        {loading && <LoadingState />}
        {!loading && error && (
          <ErrorState description={error} onRetry={() => void fetchPlans()} />
        )}
        {!loading && !error && plans.length === 0 && (
          <EmptyState
            title={t('No subscription services available')}
            description={t('Subscription services have not been published yet')}
          />
        )}
        {!loading && !error && plans.length > 0 && (
          <div className='grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3'>
            {plans.map((plan, index) => {
              const isPopular = index === 0 && plans.length > 1
              const price = Number(plan.price_per_seat || 0).toFixed(2)
              const groupRatios = parseGroupRatios(plan.group_ratios)
              const allowedModels = parseAllowedModels(plan.allowed_models)
              const benefits = [
                `${t('Per-seat quota')}: ${formatQuota(plan.quota_per_seat)}`,
                `${t('Validity Period')}: ${t('{{count}} month(s)', {
                  count: plan.duration_months || 1,
                })}`,
                plan.shared_pool_enabled
                  ? `${t('Shared quota pool')}`
                  : `${t('Independent seat quota')}`,
                `${t('Max seats')}: ${plan.max_seats > 0 ? plan.max_seats : t('Unlimited')}`,
                ...groupRatios
                  .slice(0, 4)
                  .map(
                    ([group, ratio]) => `${t('Group ratio')} ${group}: ${ratio}`
                  ),
                allowedModels.length > 0
                  ? `${t('Allowed models')}: ${allowedModels.slice(0, 3).join(', ')}${allowedModels.length > 3 ? '…' : ''}`
                  : `${t('Allowed models')}: ${t('All models')}`,
              ]

              return (
                <Card
                  key={plan.id}
                  className={
                    isPopular ? 'border-primary/70 shadow-sm' : undefined
                  }
                >
                  <CardContent className='flex h-full flex-col p-3.5 sm:p-4'>
                    <div className='mb-2 flex items-start justify-between gap-3'>
                      <div className='min-w-0'>
                        <h4 className='truncate font-semibold'>{plan.title}</h4>
                        {plan.subtitle && (
                          <p className='text-muted-foreground truncate text-xs'>
                            {plan.subtitle}
                          </p>
                        )}
                      </div>
                      {isPopular && (
                        <StatusBadge
                          variant='info'
                          copyable={false}
                          className='shrink-0'
                        >
                          <Sparkles className='h-3 w-3' />
                          {t('Recommended')}
                        </StatusBadge>
                      )}
                    </div>

                    <div className='py-2'>
                      <span className='text-primary text-2xl font-bold'>
                        ${price}
                      </span>
                      <span className='text-muted-foreground ml-1 text-xs'>
                        / {t('seat')} / {t('month')}
                      </span>
                    </div>

                    <div className='flex-1 space-y-1.5 pb-3'>
                      {benefits.map((label) => (
                        <div
                          key={label}
                          className='text-muted-foreground flex items-start gap-2 text-xs'
                        >
                          <Check className='text-primary mt-0.5 h-3 w-3 shrink-0' />
                          <span>{label}</span>
                        </div>
                      ))}
                    </div>

                    <Separator className='mb-3' />
                    <Button
                      variant='outline'
                      className='w-full'
                      onClick={() => {
                        setSelectedPlan(plan)
                        setPurchaseOpen(true)
                      }}
                    >
                      {t('Subscribe Now')}
                    </Button>
                  </CardContent>
                </Card>
              )
            })}
          </div>
        )}

        <TeamPlanPurchaseDialog
          open={purchaseOpen}
          onOpenChange={setPurchaseOpen}
          plan={selectedPlan}
          userQuota={userQuota}
          onPurchaseSuccess={fetchPlans}
        />
      </PageTransition>
    </PublicLayout>
  )
}
