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

export function Limits() {
  const { t } = useTranslation()

  const rejections = [
    {
      name: '429',
      type: 'Rate limited',
      description: t(
        'A model request gets a JSON error stating the window and the cap; API and web routes may return an empty body with a Retry-After header.'
      ),
    },
    {
      name: '503',
      type: 'Overload',
      description: t(
        'Relay requests are rejected while system resources exceed the configured threshold. Retry with backoff.'
      ),
    },
    {
      name: '403',
      type: 'Quota',
      description: t(
        'The wallet or subscription cannot cover the request; the error code is insufficient_user_quota.'
      ),
    },
    {
      name: '401 / 403',
      type: 'Permissions',
      description: t(
        'The key is missing, invalid, or expired, or it is not allowed to use the requested model, group, or IP.'
      ),
    },
  ]

  return (
    <DocsSection
      id={DOCS_SECTION_IDS.limits}
      level={1}
      title={t('Concurrency & rate limits')}
      description={t(
        'How request limits are counted, what the gateway returns when you exceed them, and how to back off safely.'
      )}
    >
      <p className='text-sm font-medium'>{t('How limits are counted')}</p>
      <ul className='text-muted-foreground list-disc space-y-1 pl-5 text-sm leading-relaxed'>
        <li>
          {t(
            'Limits are configured per user group. Each rule sets a time window in minutes, a total request cap, and a successful-request cap.'
          )}
        </li>
        <li>
          {t(
            'The total cap counts every request in the window, and 0 means unlimited. The successful cap counts only successful requests, and its configured value must be at least 1.'
          )}
        </li>
        <li>
          {t(
            'A group-specific rule overrides the global rule. A group with its own rule is counted per user and group; other groups share the user-wide counter.'
          )}
        </li>
        <li>
          {t(
            'Rate limiting runs before a model request reaches an upstream channel, so rejected requests are not forwarded to a provider.'
          )}
        </li>
      </ul>
      <p className='text-sm font-medium'>{t('When a request is rejected')}</p>
      <DocsFieldTable rows={rejections} />
      <p className='text-sm font-medium'>{t('Best practices')}</p>
      <ul className='text-muted-foreground list-disc space-y-1 pl-5 text-sm leading-relaxed'>
        <li>
          {t(
            'Limit client concurrency and add exponential backoff with jitter for 429 and 5xx responses.'
          )}
        </li>
        <li>
          {t(
            'Honor Retry-After instead of retrying immediately, and never hammer an endpoint that is already rate limited.'
          )}
        </li>
        <li>
          {t(
            'Reuse HTTP connections and set generous read timeouts for streaming responses.'
          )}
        </li>
        <li>
          {t(
            'The gateway may retry or fail over between channels internally, but your client must still handle 5xx responses.'
          )}
        </li>
        <li>
          {t(
            'Contact the administrator or support if you need a higher request limit for your group.'
          )}
        </li>
      </ul>
      <DocsCallout tone='note' title={t('Limits are site-specific')}>
        <p>
          {t(
            'The values actually enforced depend on the plan and group the administrator configured. If you are unsure which limits apply to your key, contact support.'
          )}
        </p>
        <div className='mt-2'>
          <Link to='/tickets' className='text-primary underline'>
            {t('Open Support tickets')}
          </Link>
        </div>
      </DocsCallout>
    </DocsSection>
  )
}
