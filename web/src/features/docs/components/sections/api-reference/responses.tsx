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

type ApiResponsesProps = {
  baseUrl: string
}

export function ApiResponses(props: ApiResponsesProps) {
  const { t } = useTranslation()

  const requestFields = [
    {
      name: 'model',
      type: 'string',
      required: true,
      description: t('Model name from Models & pricing.'),
    },
    {
      name: 'input',
      type: 'string | array',
      required: true,
      description: t('A prompt string or a list of input items.'),
    },
    {
      name: 'instructions',
      type: 'string',
      description: t('System-level guidance for the response.'),
    },
    {
      name: 'stream',
      type: 'boolean',
      description: t('When true, the response uses typed server-sent events.'),
    },
    {
      name: 'tools',
      type: 'array',
      description: t('Tool definitions available to the model.'),
    },
    {
      name: 'max_output_tokens',
      type: 'integer',
      description: t('Token cap for the generated output.'),
    },
  ]

  const responseFields = [
    {
      name: 'id',
      type: 'string',
      description: t('Response identifier used for retrieval.'),
    },
    {
      name: 'object',
      type: 'string',
      description: t('Always response on this route.'),
    },
    {
      name: 'status',
      type: 'string',
      description: t('Lifecycle state of the response.'),
    },
    {
      name: 'output',
      type: 'array',
      description: t('Generated output items.'),
    },
    {
      name: 'usage',
      type: 'object',
      description: t('Token accounting for the request.'),
    },
  ]

  const request = `curl ${props.baseUrl}/v1/responses \\
  -H "Authorization: Bearer $NEW_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "gpt-4.1-mini",
    "input": "Explain API gateways in one sentence."
  }'`

  return (
    <section className='space-y-3'>
      <h3 className='text-base font-semibold'>{t('Responses API')}</h3>
      <p className='text-muted-foreground text-sm leading-relaxed'>
        {t(
          'POST /v1/responses creates a response. Retrieve a stored one with GET /v1/responses/{response_id}, and compact long conversations with POST /v1/responses/compact.'
        )}
      </p>
      <DocsFieldTable rows={requestFields} />
      <p className='text-sm font-medium'>{t('Response fields')}</p>
      <DocsFieldTable rows={responseFields} />
      <DocsCode code={request} language='bash' title='cURL' />
      <DocsCallout tone='note' title={t('Streaming and transport')}>
        <p>
          {t(
            'With stream enabled, the endpoint emits typed events such as response.created, response.output_text.delta, and response.completed instead of plain deltas. GET /v1/responses upgrades to a WebSocket when the client requests that transport.'
          )}
        </p>
      </DocsCallout>
    </section>
  )
}
