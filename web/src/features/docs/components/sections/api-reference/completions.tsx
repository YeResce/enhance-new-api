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

type ApiCompletionsProps = {
  baseUrl: string
}

export function ApiCompletions(props: ApiCompletionsProps) {
  const { t } = useTranslation()

  const requestFields = [
    {
      name: 'prompt',
      type: 'string',
      required: true,
      description: t('Text prompt to complete.'),
    },
    {
      name: 'model',
      type: 'string',
      required: true,
      description: t('Model name from Models & pricing.'),
    },
    {
      name: 'max_tokens',
      type: 'integer',
      description: t('Token cap for the completion.'),
    },
    {
      name: 'stream',
      type: 'boolean',
      description: t('When true, the response uses server-sent events.'),
    },
  ]

  const request = `curl ${props.baseUrl}/v1/completions \\
  -H "Authorization: Bearer $NEW_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "gpt-3.5-turbo-instruct",
    "prompt": "Write a haiku about gateways.",
    "max_tokens": 64
  }'`

  return (
    <section className='space-y-3'>
      <h3 className='text-base font-semibold'>{t('Legacy completions')}</h3>
      <p className='text-muted-foreground text-sm leading-relaxed'>
        {t(
          'POST /v1/completions serves the legacy text-completion format. The response uses choices[].text instead of a message object, and streaming works the same way as chat completions.'
        )}
      </p>
      <DocsFieldTable rows={requestFields} />
      <DocsCode code={request} language='bash' title='cURL' />
      <DocsCallout tone='note' title={t('Prefer chat completions')}>
        <p>
          {t(
            'New integrations should use /v1/chat/completions or /v1/responses. This route is kept for older clients and for models that only accept raw completions.'
          )}
        </p>
      </DocsCallout>
    </section>
  )
}
