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

type ApiGeminiProps = {
  baseUrl: string
}

export function ApiGemini(props: ApiGeminiProps) {
  const { t } = useTranslation()

  const requestFields = [
    {
      name: 'contents',
      type: 'array',
      required: true,
      description: t('Conversation contents in Gemini format.'),
    },
    {
      name: 'systemInstruction',
      type: 'object',
      description: t('System instruction, sent outside the contents list.'),
    },
    {
      name: 'generationConfig.temperature',
      type: 'number',
      description: t('Sampling temperature.'),
    },
    {
      name: 'generationConfig.maxOutputTokens',
      type: 'integer',
      description: t('Token cap for the generated output.'),
    },
    {
      name: 'generationConfig.topP',
      type: 'number',
      description: t('Nucleus sampling probability.'),
    },
  ]

  const responseFields = [
    {
      name: 'candidates',
      type: 'array',
      description: t(
        'Each entry has content with parts, plus a finishReason when generation ends.'
      ),
    },
    {
      name: 'usageMetadata',
      type: 'object',
      description: t(
        'promptTokenCount, candidatesTokenCount, and totalTokenCount.'
      ),
    },
  ]

  const request = `curl "${props.baseUrl}/v1beta/models/gemini-2.5-flash:generateContent" \\
  -H "x-goog-api-key: $GEMINI_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "contents": [
      { "role": "user", "parts": [{ "text": "Hello!" }] }
    ]
  }'`

  return (
    <section className='space-y-3'>
      <h3 className='text-base font-semibold'>{t('Gemini native API')}</h3>
      <p className='text-muted-foreground text-sm leading-relaxed'>
        {t(
          'POST /v1beta/models/{model}:generateContent accepts native Gemini payloads. Authenticate with x-goog-api-key or the ?key= query parameter. The :streamGenerateContent variant streams chunked JSON, and GET /v1beta/models lists models in Gemini format.'
        )}
      </p>
      <DocsFieldTable rows={requestFields} />
      <p className='text-sm font-medium'>{t('Response fields')}</p>
      <DocsFieldTable rows={responseFields} />
      <DocsCode code={request} language='bash' title='cURL' />
      <DocsCallout tone='warning' title={t('Not implemented')}>
        <p>
          {t(
            'The :countTokens method is not implemented and returns 404. Estimate tokens from the usage metadata of a real request instead.'
          )}
        </p>
      </DocsCallout>
    </section>
  )
}
