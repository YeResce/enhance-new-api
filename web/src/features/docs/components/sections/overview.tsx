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

export function Overview() {
  const { t } = useTranslation()

  return (
    <DocsSection
      id={DOCS_SECTION_IDS.overview}
      title={t('Overview')}
      description={t(
        'This site provides a unified API gateway for AI models. Use one API key, one base URL, and the protocol your client already speaks.'
      )}
    >
      <p className='text-muted-foreground text-sm leading-relaxed'>
        {t(
          'The gateway routes each request to an available upstream channel, applies your group and model permissions, and settles usage against your wallet or subscription.'
        )}
      </p>
      <ul className='text-muted-foreground list-disc space-y-1 pl-5 text-sm leading-relaxed'>
        <li>
          {t(
            'One OpenAI-compatible API plus native Claude and Gemini endpoints.'
          )}
        </li>
        <li>
          {t(
            'Pay-as-you-go billing from your wallet, with optional subscription plans for predictable usage.'
          )}
        </li>
        <li>
          {t(
            'Team workspaces with seats, roles, shared or per-seat quota, and team API keys.'
          )}
        </li>
        <li>
          {t(
            'Usage logs, bills, and support tickets for day-to-day operations.'
          )}
        </li>
      </ul>
      <DocsCallout tone='tip' title={t('Where to go next')}>
        <p>
          {t(
            'Create an API key in the console, compare models and prices in the model catalog, and review available plans in the subscription catalog.'
          )}
        </p>
        <div className='mt-2 flex flex-wrap gap-x-4 gap-y-1'>
          <Link to='/keys' className='text-primary underline'>
            {t('Open API keys')}
          </Link>
          <Link to='/pricing' className='text-primary underline'>
            {t('Open Models & pricing')}
          </Link>
          <Link to='/team-plans' className='text-primary underline'>
            {t('Open Subscription services')}
          </Link>
        </div>
      </DocsCallout>
    </DocsSection>
  )
}
