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

type ApiMessagesProps = {
  baseUrl: string
}

export function ApiMessages(props: ApiMessagesProps) {
  const { t } = useTranslation()

  const requestFields = [
    {
      name: 'model',
      type: 'string',
      required: true,
      description: t('Claude model name from Models & pricing.'),
    },
    {
      name: 'max_tokens',
      type: 'integer',
      required: true,
      description: t('Required token cap for the reply.'),
    },
    {
      name: 'messages',
      type: 'array',
      required: true,
      description: t('Anthropic-style message entries with role and content.'),
    },
    {
      name: 'system',
      type: 'string',
      description: t('System prompt, sent outside the message list.'),
    },
    {
      name: 'stream',
      type: 'boolean',
      description: t(
        'When true, the response uses message_start, content_block_delta, and message_stop events.'
      ),
    },
    {
      name: 'tools',
      type: 'array',
      description: t('Tool definitions available to the model.'),
    },
    {
      name: 'thinking',
      type: 'object',
      description: t(
        'Extended thinking configuration, for models that support it.'
      ),
    },
  ]

  const responseFields = [
    {
      name: 'id',
      type: 'string',
      description: t('Message identifier.'),
    },
    {
      name: 'type',
      type: 'string',
      description: t('Always message for a successful reply.'),
    },
    {
      name: 'role',
      type: 'string',
      description: t('Always assistant in the response.'),
    },
    {
      name: 'content',
      type: 'array',
      description: t('Content blocks, such as text or tool_use.'),
    },
    {
      name: 'stop_reason',
      type: 'string',
      description: t('Why generation stopped.'),
    },
    {
      name: 'usage',
      type: 'object',
      description: t('Token accounting fields reported by the upstream.'),
    },
  ]

  const request = `curl ${props.baseUrl}/v1/messages \\
  -H "x-api-key: $NEW_API_KEY" \\
  -H "anthropic-version: 2023-06-01" \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "claude-sonnet-4-20250514",
    "max_tokens": 256,
    "messages": [{"role": "user", "content": "Hello!"}]
  }'`

  const error = `{
  "type": "error",
  "error": { "type": "invalid_request_error", "message": "..." }
}`

  return (
    <section className='space-y-3'>
      <h3 className='text-base font-semibold'>{t('Claude messages')}</h3>
      <p className='text-muted-foreground text-sm leading-relaxed'>
        {t(
          'POST /v1/messages speaks the Anthropic Messages API. Authenticate with Authorization: Bearer or with x-api-key plus anthropic-version: 2023-06-01.'
        )}
      </p>
      <DocsFieldTable rows={requestFields} />
      <p className='text-sm font-medium'>{t('Response fields')}</p>
      <DocsFieldTable rows={responseFields} />
      <DocsCode code={request} language='bash' title='cURL' />
      <DocsCallout tone='note' title={t('Errors')}>
        <p>{t('Claude-format errors use the following envelope.')}</p>
        <DocsCode code={error} language='json' title='JSON' />
      </DocsCallout>
    </section>
  )
}
