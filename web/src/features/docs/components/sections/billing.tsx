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
import { DocsCode } from '../docs-code'
import { DocsSection } from '../docs-section'
import { DocsSteps } from '../docs-steps'

export function Billing() {
  const { t } = useTranslation()

  const insufficientQuotaSample = `{
  "error": {
    "message": "Insufficient user quota",
    "type": "new_api_error",
    "param": "",
    "code": "insufficient_user_quota"
  }
}`

  return (
    <DocsSection
      id={DOCS_SECTION_IDS.billing}
      level={1}
      title={t('Billing')}
      description={t(
        'Pay-as-you-go usage is charged to a prepaid wallet. Optional subscription plans are described in the next section.'
      )}
    >
      <p className='text-sm font-medium'>{t('Wallet and pay-as-you-go')}</p>
      <p className='text-muted-foreground text-sm leading-relaxed'>
        {t(
          'The wallet funds pay-as-you-go usage. A redeemed code adds to the balance immediately, and a completed top-up credits the wallet.'
        )}
      </p>
      <DocsSteps
        steps={[
          {
            title: t('Top up or redeem'),
            description: t(
              'Open Wallet and choose an available payment method, or redeem a code. A redeemed code credits the balance immediately.'
            ),
          },
          {
            title: t('Send requests'),
            description: t(
              'When no subscription covers a request, it pre-consumes quota from the wallet. When the request finishes, the charge settles against actual usage and the unused difference is refunded.'
            ),
          },
          {
            title: t('Review usage logs'),
            description: t(
              'Successful usage appears in Usage Logs together with the model, group, tokens, and quota charged.'
            ),
          },
        ]}
      />
      <p className='text-sm font-medium'>{t('Metering and prices')}</p>
      <ul className='text-muted-foreground list-disc space-y-1 pl-5 text-sm leading-relaxed'>
        <li>
          {t(
            'Token-based models price input tokens, output tokens, and cache reads and writes per 1M tokens.'
          )}
        </li>
        <li>{t('Some models are billed per request instead of per token.')}</li>
        <li>
          {t(
            'Image, audio, video, and task models are billed per generated image, second, credit, or task unit.'
          )}
        </li>
      </ul>
      <p className='text-muted-foreground text-sm leading-relaxed'>
        {t(
          'Prices shown in Models & pricing are the effective prices for the group named there.'
        )}
      </p>
      <p className='text-sm font-medium'>{t('Group ratio')}</p>
      <p className='text-muted-foreground text-sm leading-relaxed'>
        {t(
          'The group assigned to a token can multiply the base price. The final charge for each request is recorded in the usage log.'
        )}
      </p>
      <p className='text-sm font-medium'>{t('Display currency')}</p>
      <p className='text-muted-foreground text-sm leading-relaxed'>
        {t(
          'The site may display quota as USD, CNY, a custom currency, or tokens, according to the quota_display_type display setting. Bills and usage logs are the source of truth for the amount actually charged.'
        )}
      </p>
      <p className='text-sm font-medium'>{t('Insufficient balance')}</p>
      <p className='text-muted-foreground text-sm leading-relaxed'>
        {t(
          'When the wallet cannot cover a request, the request is rejected before the upstream call. The API answers with HTTP 403 and the error code insufficient_user_quota.'
        )}
      </p>
      <DocsCode code={insufficientQuotaSample} language='json' title='JSON' />
      <DocsCallout tone='tip' title={t('Where to manage')}>
        <p>
          {t(
            'Top up or redeem a code in the wallet, review charges in the usage logs, and compare prices in the model catalog.'
          )}
        </p>
        <div className='mt-2 flex flex-wrap gap-x-4 gap-y-1'>
          <Link to='/wallet' className='text-primary underline'>
            {t('Open Wallet')}
          </Link>
          <Link to='/usage-logs' className='text-primary underline'>
            {t('Open Usage Logs')}
          </Link>
          <Link to='/pricing' className='text-primary underline'>
            {t('Open Models & pricing')}
          </Link>
        </div>
      </DocsCallout>
      <DocsCallout tone='note' title={t('Prices can change')}>
        <p>
          {t(
            'This documentation does not list prices because they can change. Always check the model page and the usage log for the amount actually charged.'
          )}
        </p>
      </DocsCallout>
    </DocsSection>
  )
}
