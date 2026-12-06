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

import { DocsCallout } from '../../docs-callout'
import { DocsCode } from '../../docs-code'
import { DocsFieldTable } from '../../docs-field-table'

type ApiModelsUsageProps = {
  baseUrl: string
}

export function ApiModelsUsage(props: ApiModelsUsageProps) {
  const { t } = useTranslation()

  const modelFields = [
    {
      name: 'object',
      type: 'string',
      description: t('Always list on the OpenAI-compatible route.'),
    },
    {
      name: 'data',
      type: 'array',
      description: t(
        'Model entries with id, object set to model, created, and owned_by.'
      ),
    },
  ]

  const usageFields = [
    {
      name: 'name',
      type: 'string',
      description: t('Token name.'),
    },
    {
      name: 'total_granted',
      type: 'number',
      description: t('Quota granted to the token.'),
    },
    {
      name: 'total_used',
      type: 'number',
      description: t('Quota consumed so far.'),
    },
    {
      name: 'total_available',
      type: 'number',
      description: t('Quota remaining.'),
    },
    {
      name: 'unlimited_quota',
      type: 'boolean',
      description: t('Whether the token has no quota limit.'),
    },
    {
      name: 'model_limits',
      type: 'object',
      description: t('Per-model limits configured on the token.'),
    },
    {
      name: 'model_limits_enabled',
      type: 'boolean',
      description: t('Whether model limits are enforced.'),
    },
    {
      name: 'expires_at',
      type: 'integer',
      description: t('Expiry timestamp in milliseconds; 0 means no expiry.'),
    },
    {
      name: 'team_quota',
      type: 'object',
      description: t(
        'Present for team members: total_available and total_used of the team quota.'
      ),
    },
  ]

  const models = `curl ${props.baseUrl}/v1/models \\
  -H "Authorization: Bearer $NEW_API_KEY"`

  return (
    <section className='space-y-3'>
      <h3 className='text-base font-semibold'>{t('Models and key usage')}</h3>
      <p className='text-muted-foreground text-sm leading-relaxed'>
        {t(
          'GET /v1/models returns the models this key may call. With x-api-key and anthropic-version, or with Gemini keys, the response is shaped for that protocol instead.'
        )}
      </p>
      <DocsFieldTable rows={modelFields} />
      <DocsCode code={models} language='bash' title='cURL' />
      <p className='text-sm font-medium'>{t('Key usage')}</p>
      <p className='text-muted-foreground text-sm leading-relaxed'>
        {t(
          'GET /api/usage/token/ returns an object set to token_usage with the quota fields below. It requires the Authorization bearer header.'
        )}
      </p>
      <DocsFieldTable rows={usageFields} />
      <DocsCallout tone='warning' title={t('401 Unauthorized')}>
        <p>
          {t(
            'The usage route returns 401 when the Authorization header is missing or invalid. Check the key and resend the request.'
          )}
        </p>
      </DocsCallout>
    </section>
  )
}
