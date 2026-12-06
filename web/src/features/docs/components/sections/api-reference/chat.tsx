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

import { DocsCode } from '../../docs-code'
import { DocsFieldTable } from '../../docs-field-table'

type ApiChatProps = {
  baseUrl: string
}

export function ApiChat(props: ApiChatProps) {
  const { t } = useTranslation()

  const requestFields = [
    {
      name: 'model',
      type: 'string',
      required: true,
      description: t('Model name from Models & pricing.'),
    },
    {
      name: 'messages',
      type: 'array',
      required: true,
      description: t(
        'Conversation entries with role and content. Content may contain text, image, and file parts.'
      ),
    },
    {
      name: 'stream',
      type: 'boolean',
      description: t('When true, the response uses server-sent events.'),
    },
    {
      name: 'stream_options',
      type: 'object',
      description: t(
        'Set include_usage to receive a final usage chunk while streaming.'
      ),
    },
    {
      name: 'max_tokens',
      type: 'integer',
      description: t(
        'Token cap for the reply. max_completion_tokens is the current alias.'
      ),
    },
    {
      name: 'temperature',
      type: 'number',
      description: t('Sampling temperature.'),
    },
    {
      name: 'top_p',
      type: 'number',
      description: t('Nucleus sampling probability.'),
    },
    {
      name: 'tools',
      type: 'array',
      description: t('Tool definitions available to the model.'),
    },
    {
      name: 'tool_choice',
      type: 'string | object',
      description: t('Tool selection mode.'),
    },
    {
      name: 'response_format',
      type: 'object',
      description: t(
        'Response format, for example JSON mode when the model supports it.'
      ),
    },
  ]

  const responseFields = [
    {
      name: 'id',
      type: 'string',
      description: t('Unique completion identifier.'),
    },
    {
      name: 'object',
      type: 'string',
      description: t('Always chat.completion on this route.'),
    },
    {
      name: 'created',
      type: 'integer',
      description: t('Unix timestamp of the request.'),
    },
    {
      name: 'model',
      type: 'string',
      description: t('Model that produced the reply.'),
    },
    {
      name: 'choices',
      type: 'array',
      description: t(
        'Each entry has index, message with role and content (plus optional tool_calls), and finish_reason.'
      ),
    },
    {
      name: 'usage',
      type: 'object',
      description: t(
        'prompt_tokens, completion_tokens, total_tokens, and optional prompt_tokens_details.'
      ),
    },
  ]

  const request = `curl ${props.baseUrl}/v1/chat/completions \\
  -H "Authorization: Bearer $NEW_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "gpt-4o-mini",
    "messages": [{"role": "user", "content": "Hello!"}],
    "stream": false
  }'`

  const response = `{
  "id": "chatcmpl-123",
  "object": "chat.completion",
  "created": 1749139200,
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
    <section className='space-y-3'>
      <h3 className='text-base font-semibold'>{t('Chat completions')}</h3>
      <p className='text-muted-foreground text-sm leading-relaxed'>
        {t(
          'POST /v1/chat/completions is the main OpenAI-compatible endpoint. Set stream to true and read data: lines for incremental output.'
        )}
      </p>
      <p className='text-sm font-medium'>{t('Request fields')}</p>
      <DocsFieldTable rows={requestFields} />
      <p className='text-sm font-medium'>{t('Response fields')}</p>
      <DocsFieldTable rows={responseFields} />
      <DocsCode code={request} language='bash' title='cURL' />
      <DocsCode code={response} language='json' title='JSON' />
    </section>
  )
}
