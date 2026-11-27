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
import { useQuery } from '@tanstack/react-query'
import {
  BookOpen,
  CreditCard,
  FileText,
  KeyRound,
  ListChecks,
  RadioTower,
  ShieldCheck,
  TerminalSquare,
  Timer,
} from 'lucide-react'
import { useCallback, useId, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { SectionPageLayout } from '@/components/layout'
import { Button } from '@/components/ui/button'
import { getApiKeys } from '@/features/keys/api'
import type { ApiKey } from '@/features/keys/types'
import { getUserModels } from '@/lib/api'
import { ROLE } from '@/lib/roles'
import { requireServerSuccess } from '@/lib/server-error-message'
import { cn } from '@/lib/utils'
import { useAuthStore } from '@/stores/auth-store'

import {
  useApiInfo,
  useDashboardContentVisibility,
} from '../../hooks/use-status-data'
import {
  formatDisplayKey,
  getPreferredKey,
  normalizeEndpoint,
} from '../../lib/setup-guide'
import { AccountHealthCard } from './account-health-card'
import { AnnouncementsPanel } from './announcements-panel'
import { ApiInfoPanel } from './api-info-panel'
import { FAQPanel } from './faq-panel'
import { PerformanceHealthPanel } from './performance-health-panel'
import { QuickAccess } from './quick-access'
import {
  SetupGuideCard,
  SetupGuideStrip,
  type SetupQuickAction,
  type SetupRequestExample,
  type SetupSignal,
  type SetupStep,
} from './setup-guide'
import { SummaryCards } from './summary-cards'
import { UptimePanel } from './uptime-panel'
import { UsageTrendChart } from './usage-trend-chart'

const SETUP_GUIDE_VISIBILITY_STORAGE_KEY =
  'dashboard_overview_setup_guide_expanded'

function getSavedSetupGuideExpanded(): boolean | null {
  if (typeof window === 'undefined') return null
  const saved = window.localStorage.getItem(SETUP_GUIDE_VISIBILITY_STORAGE_KEY)
  if (saved === 'expanded') return true
  if (saved === 'collapsed') return false
  return null
}

function saveSetupGuideExpanded(expanded: boolean): void {
  if (typeof window === 'undefined') return
  window.localStorage.setItem(
    SETUP_GUIDE_VISIBILITY_STORAGE_KEY,
    expanded ? 'expanded' : 'collapsed'
  )
}

/**
 * Overview: Arco workbench layout — onboarding, four KPI statistics, the
 * 24h usage trend beside account health, quick entries, then the
 * informational panels.
 */
export function OverviewDashboard() {
  const { t } = useTranslation()
  const setupGuideId = useId()
  const setupGuideToggleRef = useRef<HTMLButtonElement>(null)
  const user = useAuthStore((state) => state.auth.user)
  const { items: apiInfoItems } = useApiInfo()
  const {
    apiInfo: showApiInfoPanel,
    announcements: showAnnouncementsPanel,
    faq: showFAQPanel,
    uptimeKuma: showUptimePanel,
  } = useDashboardContentVisibility()
  const [manualSetupGuideExpanded, setManualSetupGuideExpanded] = useState<
    boolean | null
  >(() => getSavedSetupGuideExpanded())

  const requestCount = Number(user?.request_count ?? 0)
  const remainQuota = Number(user?.quota ?? 0)
  const usedQuota = Number(user?.used_quota ?? 0)
  const isAdmin = Boolean(user?.role && user.role >= ROLE.ADMIN)

  const apiKeysQuery = useQuery({
    queryKey: ['dashboard', 'overview', 'api-keys'],
    queryFn: async () => {
      const result = requireServerSuccess(await getApiKeys({ p: 1, size: 10 }))
      return result.success ? (result.data?.items ?? []) : []
    },
    staleTime: 60 * 1000,
  })

  const modelsQuery = useQuery({
    queryKey: ['dashboard', 'overview', 'user-models'],
    queryFn: async () => {
      const result = requireServerSuccess(await getUserModels())
      return result.success ? (result.data ?? []) : []
    },
    staleTime: 5 * 60 * 1000,
  })

  const startSteps = useMemo<SetupStep[]>(() => {
    const preferredKey: ApiKey | null = getPreferredKey(
      apiKeysQuery.data ?? []
    )

    return [
      {
        title: t('Create API Key'),
        description: t('Create a key for your app or service'),
        to: '/keys',
        icon: KeyRound,
        completed: Boolean(preferredKey),
      },
      {
        title: t('Add credits'),
        description: t('Keep enough balance before production traffic'),
        to: '/wallet',
        icon: CreditCard,
        completed: remainQuota > 0 || usedQuota > 0,
      },
      {
        title: t('Send a request'),
        description: t('Verify routing with Playground or your client'),
        to: '/playground',
        icon: TerminalSquare,
        completed: requestCount > 0,
      },
    ]
  }, [apiKeysQuery.data, remainQuota, requestCount, t, usedQuota])

  const quickActions = useMemo<SetupQuickAction[]>(() => {
    const actions: SetupQuickAction[] = [
      { title: t('API Keys'), to: '/keys', icon: KeyRound },
      { title: t('Usage Logs'), to: '/usage-logs', icon: FileText },
      { title: t('Pricing'), to: '/pricing', icon: BookOpen },
    ]
    if (isAdmin) {
      actions.splice(1, 0, {
        title: t('Channels'),
        to: '/channels',
        icon: RadioTower,
      })
    }
    return actions
  }, [isAdmin, t])

  const heroSignals = useMemo<SetupSignal[]>(
    () => [
      {
        label: t('Route active'),
        value:
          apiInfoItems.length > 0 ? t('Online') : t('Current domain'),
        icon: RadioTower,
        tone: 'info',
      },
      {
        label: t('Auth configured'),
        value: getPreferredKey(apiKeysQuery.data ?? [])
          ? t('Secured')
          : t('Needs API key'),
        icon: ShieldCheck,
        tone: 'success',
      },
      {
        label: t('Model selected'),
        value: modelsQuery.data?.[0] ?? t('Loading'),
        icon: Timer,
        tone: 'chart-4',
      },
    ],
    [apiInfoItems.length, apiKeysQuery.data, modelsQuery.data, t]
  )

  const requestExample = useMemo<SetupRequestExample>(() => {
    const preferredKey = getPreferredKey(apiKeysQuery.data ?? [])
    const endpoint = normalizeEndpoint(apiInfoItems[0]?.url)
    const model = modelsQuery.data?.[0] ?? 'gpt-4o-mini'

    return {
      endpoint,
      model,
      keyName: preferredKey?.name ?? t('No API key yet'),
      keyId: preferredKey?.id,
      displayKey: preferredKey
        ? formatDisplayKey(`sk-${preferredKey.key}`)
        : 'sk-...',
      ready: Boolean(preferredKey?.id && model),
    }
  }, [apiInfoItems, apiKeysQuery.data, modelsQuery.data, t])

  const completedStepCount = startSteps.filter((step) => step.completed).length
  const setupComplete = completedStepCount === startSteps.length
  const setupStatusReady = apiKeysQuery.isFetched && Boolean(user)
  const setupGuideExpanded =
    manualSetupGuideExpanded ?? (setupStatusReady && !setupComplete)

  const handleSetupGuideToggle = useCallback(() => {
    const next = !setupGuideExpanded
    setManualSetupGuideExpanded(next)
    saveSetupGuideExpanded(next)
    if (!next && setupComplete) {
      setupGuideToggleRef.current?.focus()
    }
  }, [setupComplete, setupGuideExpanded])

  const panelCount = [
    isAdmin,
    showApiInfoPanel,
    showAnnouncementsPanel,
    showFAQPanel,
    showUptimePanel,
  ].filter(Boolean).length

  return (
    <SectionPageLayout>
      <SectionPageLayout.Title>{t('Overview')}</SectionPageLayout.Title>
      <SectionPageLayout.Actions>
        {setupStatusReady && setupComplete && (
          <Button
            ref={setupGuideToggleRef}
            variant='outline'
            size='sm'
            aria-expanded={setupGuideExpanded}
            aria-controls={setupGuideId}
            onClick={handleSetupGuideToggle}
          >
            <ListChecks data-icon='inline-start' />
            {t('Setup guide')}
          </Button>
        )}
      </SectionPageLayout.Actions>
      <SectionPageLayout.Content>
        <div className='flex flex-col gap-4'>
          <div id={setupGuideId} hidden={!setupGuideExpanded}>
            {setupGuideExpanded && (
              <SetupGuideCard
                id={setupGuideId}
                steps={startSteps}
                example={requestExample}
                signals={heroSignals}
                quickActions={quickActions}
                onHide={handleSetupGuideToggle}
              />
            )}
          </div>

          {!setupGuideExpanded && !setupComplete && (
            <SetupGuideStrip
              id={setupGuideId}
              completedStepCount={completedStepCount}
              totalStepCount={startSteps.length}
              quickActions={quickActions}
              onShow={handleSetupGuideToggle}
            />
          )}

          <SummaryCards />

          <div className='grid min-w-0 grid-cols-1 gap-4 xl:grid-cols-3'>
            <div className='min-w-0 xl:col-span-2'>
              <UsageTrendChart />
            </div>
            <div className='min-w-0'>
              <AccountHealthCard />
            </div>
          </div>

          <QuickAccess isAdmin={isAdmin} />

          {panelCount > 0 && (
            <div
              className={cn(
                'grid min-w-0 grid-cols-1 gap-4',
                panelCount > 1 && 'lg:grid-cols-2'
              )}
            >
              {isAdmin && <PerformanceHealthPanel />}
              {showApiInfoPanel && <ApiInfoPanel />}
              {showAnnouncementsPanel && <AnnouncementsPanel />}
              {showFAQPanel && <FAQPanel />}
              {showUptimePanel && <UptimePanel />}
            </div>
          )}
        </div>
      </SectionPageLayout.Content>
    </SectionPageLayout>
  )
}
