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
import { Link, Navigate, useParams } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'

import { ArcoTag, type ArcoTagTone } from '@/components/arco'
import { ErrorState } from '@/components/error-state'
import { SectionPageLayout } from '@/components/layout'
import { LoadingState } from '@/components/loading-state'
import { buttonVariants } from '@/components/ui/button'
import { requireServerSuccess } from '@/lib/server-error-message'
import { useAuthStore } from '@/stores/auth-store'

import { getTeamSelf } from './api'
import { TeamBilling } from './components/team-billing'
import {
  TeamInvitationInbox,
  TeamInvitations,
} from './components/team-invitations'
import { TeamJoinRequests } from './components/team-join-requests'
import { TeamKeys } from './components/team-keys'
import { TeamMembers } from './components/team-members'
import { TeamNavigation } from './components/team-navigation'
import { TeamOverview } from './components/team-overview'
import { TeamPage } from './components/team-page'
import { TeamSettings } from './components/team-settings'
import { TeamUsage } from './components/team-usage'
import { teamScope } from './queries'
import {
  TEAM_DEFAULT_SECTION,
  TEAM_SECTION_LABELS,
  isTeamSectionId,
} from './section-registry'

const teamStatusTone: Record<string, ArcoTagTone> = {
  active: 'success',
  grace: 'warning',
  frozen: 'danger',
  dissolved: 'neutral',
}

export function TeamWorkspace() {
  const { t } = useTranslation()
  const userId = useAuthStore((state) => state.auth.user?.id)
  const { section: routeSection } = useParams({
    from: '/_authenticated/team/$section',
  })
  const section = isTeamSectionId(routeSection)
    ? routeSection
    : TEAM_DEFAULT_SECTION
  const {
    data: self,
    isPending,
    isError,
    refetch,
  } = useQuery({
    queryKey: ['team', 'self', userId],
    queryFn: async () => requireServerSuccess(await getTeamSelf()).data ?? null,
    meta: { errorToast: false },
  })
  const refresh = async () => {
    await refetch()
  }

  const team = self?.team
  const member = self?.member
  const canManageMembers =
    member?.role === 'owner' ||
    member?.capabilities?.includes('manage_members') === true
  const canViewTeamUsage =
    member?.role === 'owner' ||
    member?.capabilities?.includes('view_usage') === true

  if (
    !isError &&
    team &&
    member &&
    section === 'requests' &&
    !canManageMembers
  ) {
    return (
      <Navigate replace to='/team/$section' params={{ section: 'members' }} />
    )
  }

  return (
    <SectionPageLayout>
      <SectionPageLayout.Title>
        <span title={team?.name}>{team?.name ?? t('Team')}</span>
      </SectionPageLayout.Title>
      {team && (
        <SectionPageLayout.Actions>
          <ArcoTag dot tone={teamStatusTone[team.status] ?? 'neutral'}>
            {t(team.status.toUpperCase())}
          </ArcoTag>
        </SectionPageLayout.Actions>
      )}
      <SectionPageLayout.Content>
        {isPending && <LoadingState />}
        {isError && <ErrorState onRetry={() => void refresh()} />}
        {!isPending && !isError && (!team || !member) && (
          <div className='max-w-3xl space-y-4'>
            <TeamInvitationInbox
              key={userId}
              userId={userId}
              onRefresh={refresh}
            />
            <div className='flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t px-1 pt-3'>
              <p className='text-muted-foreground text-sm'>
                {t(
                  'Create a team and purchase seats from the team plan marketplace'
                )}
              </p>
              <Link
                to='/team-plans'
                className={buttonVariants({ variant: 'outline' })}
              >
                {t('Browse Team Plans')}
              </Link>
            </div>
          </div>
        )}
        {!isError && self && team && member && (
          <div
            key={JSON.stringify(teamScope(self))}
            className='grid min-w-0 items-start gap-4 lg:grid-cols-[11rem_minmax(0,1fr)] xl:grid-cols-[13rem_minmax(0,1fr)]'
          >
            <TeamNavigation
              section={section}
              canManageMembers={canManageMembers}
            />
            {section === 'members' && (
              <TeamMembers self={self} onRefresh={refresh} />
            )}
            {section === 'keys' && <TeamKeys self={self} />}
            {section !== 'members' && section !== 'keys' && (
              <TeamPage title={t(TEAM_SECTION_LABELS[section])}>
                {section === 'overview' && (
                  <TeamOverview
                    self={self}
                    canViewTeamUsage={canViewTeamUsage}
                  />
                )}
                {section === 'requests' && (
                  <>
                    <TeamJoinRequests self={self} onRefresh={refresh} />
                    <TeamInvitations self={self} onRefresh={refresh} />
                  </>
                )}
                {section === 'usage' && (
                  <TeamUsage self={self} canViewTeamUsage={canViewTeamUsage} />
                )}
                {section === 'billing' && <TeamBilling self={self} />}
                {section === 'settings' && (
                  <TeamSettings self={self} onRefresh={refresh} />
                )}
              </TeamPage>
            )}
          </div>
        )}
      </SectionPageLayout.Content>
    </SectionPageLayout>
  )
}
