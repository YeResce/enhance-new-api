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

import { useStatus } from '@/hooks/use-status'

import { DOCS_SECTION_IDS } from '../../constants'
import { resolveApiBaseUrl } from '../../lib/base-url'
import { DocsCallout } from '../docs-callout'
import { DocsCode } from '../docs-code'
import { DocsSection } from '../docs-section'
import { DocsSteps } from '../docs-steps'

export function QuickStart() {
  const { t } = useTranslation()
  const { status } = useStatus()
  const baseUrl = resolveApiBaseUrl(status)

  const requestSample = `curl ${baseUrl}/v1/chat/completions \\
  -H "Authorization: Bearer $NEW_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "gpt-4o-mini",
    "messages": [{"role": "user", "content": "Hello!"}]
  }'`

  const responseSample = `{
  "id": "chatcmpl-123",
  "object": "chat.completion",
  "model": "gpt-4o-mini",
  "choices": [
    {
      "index": 0,
      "message": { "role": "assistant", "content": "Hello! How can I help?" },
      "finish_reason": "stop"
    }
  ],
  "usage": { "prompt_tokens": 9, "completion_tokens": 12, "total_tokens": 21 }
}`

  return (
    <DocsSection
      id={DOCS_SECTION_IDS.quickStart}
      level={1}
      title={t('Quick start')}
      description={t(
        'Make your first request in a few minutes with an API key from this site.'
      )}
    >
      <DocsSteps
        steps={[
          {
            title: t('Create an account or sign in'),
            description: t(
              'Use the sign-in button in the header. Administrators may require email or real-name verification before API access.'
            ),
          },
          {
            title: t('Create an API key'),
            description: t(
              'Open Console → API Keys and create a key. Copy it once: the full value is not shown again. You can restrict its group, models, IPs, and expiry.'
            ),
          },
          {
            title: t('Choose a model'),
            description: t(
              'Open Models & pricing to compare models, endpoints, and prices. The model name shown there is the value to send in the request body.'
            ),
          },
          {
            title: t('Send a request'),
            description: t(
              'Use the base URL below and add /v1 for OpenAI-compatible endpoints. Replace $NEW_API_KEY with your key.'
            ),
          },
        ]}
      />
      <DocsCode code={requestSample} language='bash' title='cURL' />
      <DocsCallout tone='note' title={t('Base URL')}>
        <p>
          {t(
            'Use the site origin as the base URL, for example {{baseUrl}}. The OpenAI-compatible path is {{path}}; do not append /v1 twice.',
            { baseUrl, path: '/v1/chat/completions' }
          )}
        </p>
      </DocsCallout>
      <p className='text-sm font-medium'>{t('Example response')}</p>
      <DocsCode code={responseSample} language='json' title='JSON' />
    </DocsSection>
  )
}
