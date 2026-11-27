import { ListChecks } from 'lucide-react'
import { useId } from 'react'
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
import { useTranslation } from 'react-i18next'

import { SectionPageLayout } from '@/components/layout'
import { Button } from '@/components/ui/button'
import { useSetupGuideData } from '@/features/dashboard/hooks/use-setup-guide-data'
import { useSetupGuideExpanded } from '@/features/dashboard/hooks/use-setup-guide-expanded'
import { ROLE } from '@/lib/roles'
import { cn } from '@/lib/utils'
import { useAuthStore } from '@/stores/auth-store'

import { useDashboardContentVisibility } from '../../hooks/use-status-data'
import { AccountHealthCard } from './account-health-card'
import { AnnouncementsPanel } from './announcements-panel'
import { ApiInfoPanel } from './api-info-panel'
import { FAQPanel } from './faq-panel'
import { PerformanceHealthPanel } from './performance-health-panel'
import { QuickAccess } from './quick-access'
import { SetupGuideCard, SetupGuideStrip } from './setup-guide'
import { SummaryCards } from './summary-cards'
import { UptimePanel } from './uptime-panel'
import { UsageTrendChart } from './usage-trend-chart'

/**
 * Overview: Arco workbench layout — onboarding, four KPI statistics, the
 * 24h usage trend beside account health, quick entries, then the
 * informational panels.
 */
export function OverviewDashboard() {
  const { t } = useTranslation()
  const setupGuideId = useId()
  const user = useAuthStore((state) => state.auth.user)
  const {
    apiInfo: showApiInfoPanel,
    announcements: showAnnouncementsPanel,
    faq: showFAQPanel,
    uptimeKuma: showUptimePanel,
  } = useDashboardContentVisibility()

  const requestCount = Number(user?.request_count ?? 0)
  const remainQuota = Number(user?.quota ?? 0)
  const usedQuota = Number(user?.used_quota ?? 0)
  const isAdmin = Boolean(user?.role && user.role >= ROLE.ADMIN)

  const guide = useSetupGuideData({
    isAdmin,
    requestCount,
    remainQuota,
    usedQuota,
    hasUser: Boolean(user),
  })
  const {
    expanded: setupGuideExpanded,
    toggle: handleSetupGuideToggle,
    toggleRef: setupGuideToggleRef,
  } = useSetupGuideExpanded({
    setupComplete: guide.setupComplete,
    statusReady: guide.statusReady,
  })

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
        {guide.statusReady && guide.setupComplete && (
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
                steps={guide.steps}
                example={guide.example}
                signals={guide.signals}
                quickActions={guide.quickActions}
                onHide={handleSetupGuideToggle}
              />
            )}
          </div>

          {!setupGuideExpanded && !guide.setupComplete && (
            <SetupGuideStrip
              id={setupGuideId}
              completedStepCount={guide.completedStepCount}
              totalStepCount={guide.steps.length}
              quickActions={guide.quickActions}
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
