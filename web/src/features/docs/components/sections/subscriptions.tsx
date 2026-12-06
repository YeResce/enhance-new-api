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
import { DocsFieldTable } from '../docs-field-table'
import { DocsSection } from '../docs-section'
import { DocsSteps } from '../docs-steps'

export function Subscriptions() {
  const { t } = useTranslation()

  return (
    <DocsSection
      id={DOCS_SECTION_IDS.subscriptions}
      level={1}
      title={t('Subscriptions')}
      description={t(
        'A subscription plan reserves a fixed quota for a period instead of charging every request to the wallet.'
      )}
    >
      <p className='text-sm font-medium'>{t('Browse plans')}</p>
      <p className='text-muted-foreground text-sm leading-relaxed'>
        {t(
          'Open Subscription services to compare plans. Personal subscription plans and team services are listed in separate groups.'
        )}
      </p>
      <p className='text-sm font-medium'>{t('What a personal plan defines')}</p>
      <ul className='text-muted-foreground list-disc space-y-1 pl-5 text-sm leading-relaxed'>
        <li>{t('The price of the plan.')}</li>
        <li>
          {t(
            'The validity, which is a year, month, day, hour, or a custom duration.'
          )}
        </li>
        <li>{t('The total quota granted by the plan.')}</li>
        <li>
          {t(
            'The quota reset period: never, daily, weekly, monthly, or a custom interval.'
          )}
        </li>
        <li>{t('An optional maximum number of purchases per user.')}</li>
      </ul>
      <p className='text-sm font-medium'>{t('Purchase and manage')}</p>
      <DocsSteps
        steps={[
          {
            title: t('Choose a plan'),
            description: t(
              'Select a plan in Subscription services and confirm the purchase.'
            ),
          },
          {
            title: t('Pay the bill'),
            description: t(
              'Buying a plan creates a bill. Open Bills and finish payment on that bill page.'
            ),
          },
          {
            title: t('Track the subscription'),
            description: t(
              'My subscriptions shows the remaining quota, the expiry time, and the next quota reset.'
            ),
          },
        ]}
      />
      <p className='text-sm font-medium'>{t('Billing preference')}</p>
      <p className='text-muted-foreground text-sm leading-relaxed'>
        {t(
          'Set the billing preference in My subscriptions to choose whether requests draw on a subscription, the wallet, or both.'
        )}
      </p>
      <DocsFieldTable
        rows={[
          {
            name: 'subscription_first',
            type: 'enum',
            description: t(
              'Default. Use an active subscription first. If its quota is insufficient and the plan allows overflow to the wallet, the wallet covers the difference; otherwise the request is rejected.'
            ),
          },
          {
            name: 'wallet_first',
            type: 'enum',
            description: t(
              'Use the wallet first. If the wallet balance is insufficient, fall back to an active subscription.'
            ),
          },
          {
            name: 'subscription_only',
            type: 'enum',
            description: t(
              'Only the subscription is used. Requests are rejected when there is no active subscription or its quota is insufficient.'
            ),
          },
          {
            name: 'wallet_only',
            type: 'enum',
            description: t(
              'Only the wallet is used. Active subscriptions are ignored.'
            ),
          },
        ]}
      />
      <DocsCallout tone='note' title={t('Subscription-bound keys')}>
        <p>
          {t(
            'A key that is bound to a subscription always spends that subscription first, regardless of the billing preference.'
          )}
        </p>
      </DocsCallout>
      <p className='text-sm font-medium'>
        {t('Insufficient subscription quota')}
      </p>
      <p className='text-muted-foreground text-sm leading-relaxed'>
        {t(
          'When a subscription cannot cover a request, the API answers with HTTP 403. Check the billing preference, the remaining quota, and the reset time in My subscriptions before retrying.'
        )}
      </p>
      <DocsCallout
        tone='warning'
        title={t('Plan values are configured by the site')}
      >
        <p>
          {t(
            'Plan names, prices, and caps are configured by the site administrator. The catalog in Subscription services is authoritative.'
          )}
        </p>
      </DocsCallout>
      <DocsCallout tone='tip' title={t('Where to go')}>
        <p>
          {t(
            'Browse plans in the subscription catalog, manage active plans on the My subscriptions page, and pay bills on the Bills page.'
          )}
        </p>
        <div className='mt-2 flex flex-wrap gap-x-4 gap-y-1'>
          <Link to='/team-plans' className='text-primary underline'>
            {t('Open Subscription services')}
          </Link>
          <Link to='/my-subscriptions' className='text-primary underline'>
            {t('Open My subscriptions')}
          </Link>
          <Link to='/bills' className='text-primary underline'>
            {t('Open Bills')}
          </Link>
        </div>
      </DocsCallout>
    </DocsSection>
  )
}
