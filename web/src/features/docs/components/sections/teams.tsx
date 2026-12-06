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
import { Link } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'

import { DOCS_SECTION_IDS } from '../../constants'
import { DocsCallout } from '../docs-callout'
import { DocsSection } from '../docs-section'
import { DocsSteps } from '../docs-steps'

export function Teams() {
  const { t } = useTranslation()

  return (
    <DocsSection
      id={DOCS_SECTION_IDS.teams}
      level={1}
      title={t('Teams & enterprise')}
      description={t(
        'A team workspace buys a seat-based service, then shares models, keys, and billing across its members.'
      )}
    >
      <p className='text-sm font-medium'>{t('Buy a team service')}</p>
      <DocsSteps
        steps={[
          {
            title: t('Choose a team service'),
            description: t(
              'Open Subscription services and pick a plan from the team services group.'
            ),
          },
          {
            title: t('Create the team'),
            description: t(
              'Enter a team name and the seat count the plan allows. The purchase creates the team and reserves the seats.'
            ),
          },
          {
            title: t('Pay the bill'),
            description: t(
              'Finish payment on the generated bill. The team subscription starts once the bill is paid.'
            ),
          },
        ]}
      />
      <p className='text-muted-foreground text-sm leading-relaxed'>
        {t(
          'The plan quota is either a shared pool for all seats or independent quota per seat, depending on how the plan is configured. Additional seat packs and add-on packs can be purchased later when the plan offers them, and renewal extends the existing team subscription.'
        )}
      </p>
      <p className='text-sm font-medium'>{t('Roles and capabilities')}</p>
      <ul className='text-muted-foreground list-disc space-y-1 pl-5 text-sm leading-relaxed'>
        <li>
          {t(
            'Owners have every capability, and only the owner can change roles.'
          )}
        </li>
        <li>{t('Admins have the capabilities the owner grants them.')}</li>
        <li>{t('Members have the capabilities the owner grants them.')}</li>
      </ul>
      <p className='text-muted-foreground text-sm leading-relaxed'>
        {t(
          'Capabilities are manage_members, manage_billing, manage_keys, view_usage, and manage_models. A member cannot grant capabilities beyond their own.'
        )}
      </p>
      <p className='text-sm font-medium'>
        {t('Invitations and join requests')}
      </p>
      <p className='text-muted-foreground text-sm leading-relaxed'>
        {t(
          'Team members can be invited by username, by email, or through an invite link. Join requests can be reviewed by members who hold the manage_members capability.'
        )}
      </p>
      <p className='text-sm font-medium'>{t('Team keys')}</p>
      <p className='text-muted-foreground text-sm leading-relaxed'>
        {t(
          'Team keys are created inside the team workspace. A key can be restricted by group, model list, and auto-group order, and its usage is attributed to the owning member.'
        )}
      </p>
      <p className='text-sm font-medium'>{t('Usage and billing')}</p>
      <p className='text-muted-foreground text-sm leading-relaxed'>
        {t(
          'The team workspace shows the team overview, per-member usage, request records, and bills. Renewal and add-on packs are purchased from the same place.'
        )}
      </p>
      <p className='text-sm font-medium'>
        {t('Enterprise real-name verification')}
      </p>
      <p className='text-muted-foreground text-sm leading-relaxed'>
        {t(
          'Security & Access offers identity verification for a person or an enterprise. Enterprise verification requires the enterprise name and the unified social credit code. The stored data is masked, and the server enforces the restrictions.'
        )}
      </p>
      <p className='text-muted-foreground text-sm leading-relaxed'>
        {t(
          'Depending on site configuration, verification may be required before registration, API calls, key creation, top-up, or other restricted actions.'
        )}
      </p>
      <p className='text-sm font-medium'>{t('Support')}</p>
      <p className='text-muted-foreground text-sm leading-relaxed'>
        {t(
          'Open a support ticket when a team control is missing or a bill needs review. Bills are listed on the Bills page.'
        )}
      </p>
      <div className='flex flex-wrap gap-x-4 gap-y-1'>
        <Link to='/bills' className='text-primary text-sm underline'>
          {t('Open Bills')}
        </Link>
      </div>
      <DocsCallout tone='tip' title={t('Where to go')}>
        <p>
          {t(
            'Browse team services in the subscription catalog, verify an identity on the Security & Access page, and contact the operator through support tickets.'
          )}
        </p>
        <div className='mt-2 flex flex-wrap gap-x-4 gap-y-1'>
          <Link to='/team-plans' className='text-primary underline'>
            {t('Open Subscription services')}
          </Link>
          <Link to='/security' className='text-primary underline'>
            {t('Open Security & Access')}
          </Link>
          <Link to='/tickets' className='text-primary underline'>
            {t('Open Support tickets')}
          </Link>
        </div>
      </DocsCallout>
      <DocsCallout tone='note' title={t('Enforced by the server')}>
        <p>
          {t(
            'Seat counts, prices, and capabilities are enforced by the server. If a control you need is missing, contact the team owner or support.'
          )}
        </p>
      </DocsCallout>
    </DocsSection>
  )
}
