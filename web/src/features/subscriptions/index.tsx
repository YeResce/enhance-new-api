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
import { Info, Plus } from 'lucide-react'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { SectionPageLayout } from '@/components/layout'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  TeamPacksAdmin,
  type TeamPacksAdminHandle,
} from '@/features/team-admin/components/team-packs-admin'
import {
  TeamPlansAdmin,
  type TeamPlansAdminHandle,
} from '@/features/team-admin/components/team-plans-admin'
import { TeamTeamsAdmin } from '@/features/team-admin/components/team-teams-admin'

import { SubscriptionsDialogs } from './components/subscriptions-dialogs'
import { SubscriptionsPrimaryButtons } from './components/subscriptions-primary-buttons'
import {
  SubscriptionsProvider,
  useSubscriptions,
} from './components/subscriptions-provider'
import { SubscriptionsTable } from './components/subscriptions-table'

function SubscriptionsContent() {
  const { t } = useTranslation()
  const { complianceConfirmed } = useSubscriptions()
  const [section, setSection] = useState('personal')
  const teamPlansAdminRef = useRef<TeamPlansAdminHandle>(null)
  const teamPacksAdminRef = useRef<TeamPacksAdminHandle>(null)

  return (
    <>
      <SectionPageLayout fixedContent>
        <SectionPageLayout.Title>
          {t('Subscription Management')}
        </SectionPageLayout.Title>
        <SectionPageLayout.Actions>
          <div className='flex items-center gap-2'>
            <Alert variant='default' className='hidden px-3 py-2 sm:flex'>
              <Info className='h-4 w-4' />
              <AlertDescription className='text-xs'>
                {t(
                  'Stripe/Creem requires creating products on the third-party platform and entering the ID'
                )}
              </AlertDescription>
            </Alert>
            {section === 'personal' && <SubscriptionsPrimaryButtons />}
            {section === 'team-plans' && (
              <Button
                size='sm'
                onClick={() => teamPlansAdminRef.current?.openCreateDialog()}
              >
                <Plus className='h-4 w-4' />
                {t('Create Subscription Service')}
              </Button>
            )}
            {section === 'packs' && (
              <Button
                size='sm'
                onClick={() => teamPacksAdminRef.current?.openCreateDialog()}
              >
                <Plus className='h-4 w-4' />
                {t('Create Pack')}
              </Button>
            )}
          </div>
        </SectionPageLayout.Actions>
        <SectionPageLayout.Content>
          <div className='flex h-full min-h-0 flex-col gap-4'>
            <Tabs value={section} onValueChange={(v) => v && setSection(v)}>
              <TabsList>
                <TabsTrigger value='personal'>
                  {t('Personal Subscriptions')}
                </TabsTrigger>
                <TabsTrigger value='team-plans'>
                  {t('Subscription Services')}
                </TabsTrigger>
                <TabsTrigger value='packs'>{t('Add-on Packs')}</TabsTrigger>
                <TabsTrigger value='teams'>{t('Teams')}</TabsTrigger>
              </TabsList>
            </Tabs>
            {!complianceConfirmed && (
              <Alert variant='destructive' className='shrink-0'>
                <AlertDescription>
                  {t(
                    'Subscription plan creation and changes are locked until the administrator confirms compliance terms in Payment Gateway settings.'
                  )}
                </AlertDescription>
              </Alert>
            )}
            {section === 'personal' && (
              <div className='min-h-0 flex-1'>
                <SubscriptionsTable />
              </div>
            )}
            {section === 'team-plans' && (
              <div className='min-h-0 flex-1'>
                <TeamPlansAdmin ref={teamPlansAdminRef} />
              </div>
            )}
            {section === 'packs' && (
              <div className='min-h-0 flex-1'>
                <TeamPacksAdmin ref={teamPacksAdminRef} />
              </div>
            )}
            {section === 'teams' && (
              <div className='min-h-0 flex-1'>
                <TeamTeamsAdmin />
              </div>
            )}
          </div>
        </SectionPageLayout.Content>
      </SectionPageLayout>

      <SubscriptionsDialogs />
    </>
  )
}

export function Subscriptions() {
  return (
    <SubscriptionsProvider>
      <SubscriptionsContent />
    </SubscriptionsProvider>
  )
}
