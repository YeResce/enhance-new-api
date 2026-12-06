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
import { CreditCard, Crown, RefreshCw } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { ArcoCard } from '@/components/arco'
import { ConfirmDialog } from '@/components/confirm-dialog'
import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { Button } from '@/components/ui/button'
import { IconBadge } from '@/components/ui/icon-badge'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { handleServerError } from '@/lib/handle-server-error'
import { requireServerSuccess } from '@/lib/server-error-message'

import {
  getPublicPlans,
  getSelfSubscriptionFull,
  updateBillingPreference,
} from '../api'
import type {
  PlanRecord,
  SubscriptionTokenPreview,
  UserSubscriptionRecord,
} from '../types'
import { MySubscriptionCard } from './my-subscription-card'

export function MySubscriptionsContent() {
  const { t } = useTranslation()
  const [plans, setPlans] = useState<PlanRecord[]>([])
  const [activeSubscriptions, setActiveSubscriptions] = useState<
    UserSubscriptionRecord[]
  >([])
  const [allSubscriptions, setAllSubscriptions] = useState<
    UserSubscriptionRecord[]
  >([])
  const [billingPreference, setBillingPreference] =
    useState('subscription_first')
  const [independentEnabled, setIndependentEnabled] = useState(false)
  const [suspensionPreview, setSuspensionPreview] = useState<
    SubscriptionTokenPreview[] | null
  >(null)
  const [loading, setLoading] = useState(true)
  const [hasLoadedSubscriptions, setHasLoadedSubscriptions] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [savingPreference, setSavingPreference] = useState(false)

  const fetchSelfSubscription = useCallback(async () => {
    try {
      const res = requireServerSuccess(await getSelfSubscriptionFull())
      if (res.data) {
        setIndependentEnabled(res.data.independent_billing_enabled === true)
        setBillingPreference(
          res.data.billing_preference || 'subscription_first'
        )
        setActiveSubscriptions(res.data.subscriptions ?? [])
        setAllSubscriptions(res.data.all_subscriptions ?? [])
      }
      setHasLoadedSubscriptions(true)
    } catch (error) {
      handleServerError(error)
    }
  }, [])

  useEffect(() => {
    const fetchPlans = async () => {
      try {
        const res = requireServerSuccess(await getPublicPlans())
        setPlans(res.data ?? [])
      } catch (error) {
        handleServerError(error)
      }
    }
    void Promise.all([fetchPlans(), fetchSelfSubscription()]).finally(() =>
      setLoading(false)
    )
  }, [fetchSelfSubscription])

  const handleRefresh = async () => {
    setRefreshing(true)
    try {
      await fetchSelfSubscription()
    } finally {
      setRefreshing(false)
    }
  }

  const handlePreferenceChange = async (
    pref: string,
    confirmed?: SubscriptionTokenPreview[]
  ) => {
    const previous = billingPreference
    setSavingPreference(true)
    if (pref !== 'subscription_independent') setBillingPreference(pref)
    try {
      const res = requireServerSuccess(
        await updateBillingPreference(pref, confirmed)
      )
      if (res.data?.confirmation_required) {
        setSuspensionPreview(res.data.tokens ?? [])
        return
      }
      setSuspensionPreview(null)
      setBillingPreference(res.data?.billing_preference || pref)
      toast.success(t('Updated successfully'))
    } catch (error) {
      setBillingPreference(previous)
      handleServerError(error, t('Update failed'))
    } finally {
      setSavingPreference(false)
    }
  }

  const activeSubscriptionIds = useMemo(
    () => new Set(activeSubscriptions.map((record) => record.subscription.id)),
    [activeSubscriptions]
  )
  const historySubscriptions = useMemo(
    () =>
      allSubscriptions.filter(
        (record) => !activeSubscriptionIds.has(record.subscription.id)
      ),
    [activeSubscriptionIds, allSubscriptions]
  )
  const planTitleMap = useMemo(() => {
    const titles = new Map<number, string>()
    for (const record of plans) {
      if (record?.plan?.id) titles.set(record.plan.id, record.plan.title)
    }
    return titles
  }, [plans])
  const tabs = [
    {
      value: 'active',
      label: t('Active'),
      subscriptions: activeSubscriptions,
      empty: t('No active subscription'),
    },
    {
      value: 'history',
      label: t('History'),
      subscriptions: historySubscriptions,
      empty: t('No subscription records'),
    },
  ]

  const noActive = activeSubscriptions.length === 0
  const independent =
    independentEnabled && billingPreference === 'subscription_independent'
  const preferences = [
    {
      value: 'subscription_first',
      label: t('Subscription First'),
      disabled: noActive,
    },
    { value: 'wallet_first', label: t('Wallet First') },
    {
      value: 'subscription_only',
      label: t('Subscription Only'),
      disabled: noActive,
    },
    { value: 'wallet_only', label: t('Wallet Only') },
  ]
  if (independentEnabled) {
    preferences.push({
      value: 'subscription_independent',
      label: t('Independent Billing'),
      disabled: noActive && !independent,
    })
  }
  const selectedPreference = preferences.find(
    ({ value }) => value === billingPreference
  )
  let preferenceNote: string | undefined
  if (independent) {
    preferenceNote = t(
      'Use the API key on each subscription to spend only that subscription’s quota. Personal API keys are suspended.'
    )
  } else if (selectedPreference?.disabled) {
    preferenceNote =
      billingPreference === 'subscription_only'
        ? t(
            'Preference saved as {{pref}}, but no active subscription. Requests will be rejected.',
            { pref: t('Subscription Only') }
          )
        : t(
            'Preference saved as {{pref}}, but no active subscription. Wallet will be used automatically.',
            { pref: t('Subscription First') }
          )
  }

  return (
    <div className='grid min-w-0 items-start gap-4 @4xl:grid-cols-[minmax(0,1fr)_18rem] @6xl:grid-cols-[minmax(0,1fr)_20rem]'>
      <ArcoCard
        aria-labelledby='my-subscriptions-heading'
        title={<span id='my-subscriptions-heading'>{t('Subscriptions')}</span>}
        icon={
          <IconBadge tone='warning'>
            <Crown className='size-4' aria-hidden='true' />
          </IconBadge>
        }
        extra={
          hasLoadedSubscriptions && (
            <Button
              variant='ghost'
              size='icon-sm'
              aria-label={t('Refresh')}
              title={t('Refresh')}
              onClick={handleRefresh}
              disabled={loading || refreshing || savingPreference}
            >
              <RefreshCw
                className={refreshing ? 'animate-spin' : undefined}
                aria-hidden='true'
              />
            </Button>
          )
        }
        bodyClassName='p-3 sm:p-4'
      >
        {loading && (
          <div role='status' className='space-y-3'>
            <span className='sr-only'>{t('Loading...')}</span>
            <Skeleton className='h-8 w-52 max-w-full' />
            <Skeleton className='h-40 w-full' />
          </div>
        )}
        {!loading && !hasLoadedSubscriptions && (
          <ErrorState
            className='min-h-32 py-4'
            action={
              <Button
                variant='outline'
                size='sm'
                onClick={handleRefresh}
                disabled={refreshing}
              >
                {t('Retry')}
              </Button>
            }
          />
        )}
        {!loading && hasLoadedSubscriptions && (
          <Tabs
            defaultValue='active'
            className='min-w-0 gap-3'
            aria-busy={refreshing}
          >
            <TabsList
              aria-label={t('Subscriptions')}
              className='max-w-full flex-wrap justify-start group-data-horizontal/tabs:h-auto'
            >
              {tabs.map(({ value, label, subscriptions }) => (
                <TabsTrigger
                  key={value}
                  value={value}
                  className='h-auto min-h-7 max-w-full flex-none whitespace-normal'
                >
                  {label} ({subscriptions.length})
                </TabsTrigger>
              ))}
            </TabsList>
            {tabs.map(({ value, subscriptions, empty }) => (
              <TabsContent
                key={value}
                value={value}
                className='focus-visible:ring-ring min-w-0 rounded-sm focus-visible:ring-2'
              >
                {subscriptions.length === 0 ? (
                  <EmptyState
                    title={empty}
                    icon={Crown}
                    className='min-h-28 py-3'
                  />
                ) : (
                  <ul className='space-y-3'>
                    {subscriptions.map(({ subscription }) => (
                      <li key={subscription.id}>
                        <MySubscriptionCard
                          subscription={subscription}
                          planTitle={planTitleMap.get(subscription.plan_id)}
                          active={value === 'active'}
                          independentBilling={independent}
                        />
                      </li>
                    ))}
                  </ul>
                )}
              </TabsContent>
            ))}
          </Tabs>
        )}
      </ArcoCard>

      {(loading || hasLoadedSubscriptions) && (
        <ArcoCard
          aria-labelledby='billing-preference-heading'
          title={
            <span id='billing-preference-heading'>
              {t('Subscription Billing Preference')}
            </span>
          }
          icon={
            <IconBadge tone='info'>
              <CreditCard className='size-4' aria-hidden='true' />
            </IconBadge>
          }
          headerClassName='h-auto min-h-11 py-1.5 [&_h3]:whitespace-normal'
          bodyClassName='gap-3 p-3 sm:p-4'
        >
          <p
            id='billing-preference-description'
            className='text-muted-foreground text-sm'
          >
            {t(
              'Choose how API requests use your subscription quota and wallet balance.'
            )}
          </p>
          {loading ? (
            <Skeleton className='h-9 w-full' />
          ) : (
            <Select
              items={preferences}
              value={billingPreference}
              disabled={savingPreference || refreshing}
              onValueChange={(value) =>
                value !== null && handlePreferenceChange(value)
              }
            >
              <SelectTrigger
                className='h-9 w-full'
                aria-labelledby='billing-preference-heading'
                aria-describedby={
                  preferenceNote
                    ? 'billing-preference-description billing-preference-note'
                    : 'billing-preference-description'
                }
              >
                <SelectValue>
                  {selectedPreference?.label ?? billingPreference}
                </SelectValue>
              </SelectTrigger>
              <SelectContent alignItemWithTrigger={false}>
                <SelectGroup>
                  {preferences.map(({ value, label, disabled }) => (
                    <SelectItem
                      key={value}
                      value={value}
                      disabled={disabled}
                      className='whitespace-normal'
                    >
                      {label}
                      {disabled ? ` (${t('No Active')})` : ''}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          )}
          {preferenceNote && !loading && (
            <p
              id='billing-preference-note'
              className='bg-muted text-muted-foreground rounded-sm px-3 py-2 text-sm'
            >
              {preferenceNote}
            </p>
          )}
        </ArcoCard>
      )}
      <ConfirmDialog
        open={suspensionPreview !== null}
        onOpenChange={(open) => {
          if (!open && !savingPreference) setSuspensionPreview(null)
        }}
        title={t('Enable independent billing')}
        desc={t(
          'Independent billing uses a separate API key for each subscription and suspends your personal API keys.'
        )}
        isLoading={savingPreference}
        handleConfirm={() => {
          if (suspensionPreview) {
            void handlePreferenceChange(
              'subscription_independent',
              suspensionPreview
            )
          }
        }}
      >
        {suspensionPreview && suspensionPreview.length > 0 && (
          <ul className='max-h-40 list-disc overflow-auto ps-5 text-sm wrap-anywhere'>
            {suspensionPreview.map((token) => (
              <li key={token.id}>{token.name}</li>
            ))}
          </ul>
        )}
      </ConfirmDialog>
    </div>
  )
}
