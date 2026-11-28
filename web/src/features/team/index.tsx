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
import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useParams } from '@tanstack/react-router'

import { SectionPageLayout } from '@/components/layout'
import { EmptyState } from '@/components/empty-state'
import { LoadingState } from '@/components/loading-state'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Button } from '@/components/ui/button'
import { getTeamSelf } from './api'
import type { TeamSelfData } from './types'
import { TeamOverview } from './components/team-overview'
import { TeamMembers } from './components/team-members'
import { TeamJoinRequests } from './components/team-join-requests'
import { TeamKeys } from './components/team-keys'
import { TeamUsage } from './components/team-usage'
import { TeamBilling } from './components/team-billing'
import { TeamSettings } from './components/team-settings'
import {
  TEAM_DEFAULT_SECTION,
  isTeamSectionId,
  type TeamSectionId,
} from './section-registry'

// TeamWorkspace is the /team console: a tabbed workspace over the caller's
// single team (§10.1). A caller without a team lands on the marketplace.
export function TeamWorkspace() {
  const { t } = useTranslation()
  const routeParams = useParams({ strict: false })
  const [self, setSelf] = useState<TeamSelfData | null>(null)
  const [loading, setLoading] = useState(true)
  const [section, setSection] = useState<TeamSectionId>(() => {
    const raw = routeParams.section
    return typeof raw === 'string' && isTeamSectionId(raw)
      ? raw
      : TEAM_DEFAULT_SECTION
  })

  useEffect(() => {
    const raw = routeParams.section
    if (typeof raw === 'string' && isTeamSectionId(raw)) {
      setSection(raw)
    }
  }, [routeParams.section])

  const refresh = useCallback(async () => {
    try {
      const res = await getTeamSelf()
      if (res.success) {
        setSelf(res.data ?? null)
      }
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  if (loading) {
    return (
      <SectionPageLayout>
        <SectionPageLayout.Title>{t('Team')}</SectionPageLayout.Title>
        <SectionPageLayout.Content>
          <LoadingState />
        </SectionPageLayout.Content>
      </SectionPageLayout>
    )
  }

  const hasTeam = !!self?.team && !!self.member

  return (
    <SectionPageLayout>
      <SectionPageLayout.Title>{t('Team')}</SectionPageLayout.Title>
      <SectionPageLayout.Content>
        {!hasTeam ? (
          <EmptyState
            title={t('You are not in a team yet')}
            description={t(
              'Create a team and purchase seats from the team plan marketplace'
            )}
            className='py-16'
            action={
              <Button render={<Link to='/team-plans' />}>
                {t('Browse Team Plans')}
              </Button>
            }
          />
        ) : (
          <div className='flex h-full min-h-0 flex-col gap-4'>
            <Tabs
              value={section}
              onValueChange={(v) => {
                if (v) setSection(v as TeamSectionId)
              }}
            >
              <TabsList>
                <TabsTrigger value='overview'>{t('Overview')}</TabsTrigger>
                <TabsTrigger value='members'>{t('Members')}</TabsTrigger>
                <TabsTrigger value='requests'>{t('Join Requests')}</TabsTrigger>
                <TabsTrigger value='keys'>{t('Team Keys')}</TabsTrigger>
                <TabsTrigger value='usage'>{t('Usage')}</TabsTrigger>
                <TabsTrigger value='billing'>{t('Billing')}</TabsTrigger>
                <TabsTrigger value='settings'>{t('Settings')}</TabsTrigger>
              </TabsList>
            </Tabs>
            <div className='flex-1 min-h-0'>
              {section === 'overview' && (
                <TeamOverview self={self} onRefresh={refresh} />
              )}
              {section === 'members' && (
                <TeamMembers self={self} onRefresh={refresh} />
              )}
              {section === 'requests' && (
                <TeamJoinRequests self={self} onRefresh={refresh} />
              )}
              {section === 'keys' && <TeamKeys self={self} />}
              {section === 'usage' && <TeamUsage />}
              {section === 'billing' && (
                <TeamBilling self={self} onRefresh={refresh} />
              )}
              {section === 'settings' && (
                <TeamSettings self={self} onRefresh={refresh} />
              )}
            </div>
          </div>
        )}
      </SectionPageLayout.Content>
    </SectionPageLayout>
  )
}
