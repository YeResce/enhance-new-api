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

import { useStatus } from '@/hooks/use-status'

import { DOCS_SECTION_IDS } from '../../constants'
import { resolveApiBaseUrl } from '../../lib/base-url'
import { DocsCallout } from '../docs-callout'
import { DocsCode } from '../docs-code'
import { DocsEndpointTable } from '../docs-endpoint-table'
import { DocsSection } from '../docs-section'

export function ModelIntegration() {
  const { t } = useTranslation()
  const { status } = useStatus()
  const baseUrl = resolveApiBaseUrl(status)

  const curlSample = `curl ${baseUrl}/v1/chat/completions \\
  -H "Authorization: Bearer <YOUR_API_KEY>" \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "<MODEL_NAME>",
    "messages": [{"role": "user", "content": "Hello!"}],
    "stream": true
  }'`

  const openaiSample = `from openai import OpenAI

client = OpenAI(
    api_key="<YOUR_API_KEY>",
    base_url="${baseUrl}/v1",
)

response = client.chat.completions.create(
    model="<MODEL_NAME>",
    messages=[{"role": "user", "content": "Hello!"}],
)`

  const anthropicSample = `import anthropic

client = anthropic.Anthropic(
    api_key="<YOUR_API_KEY>",
    base_url="${baseUrl}",
)

message = client.messages.create(
    model="<MODEL_NAME>",
    max_tokens=1024,
    messages=[{"role": "user", "content": "Hello!"}],
)`

  const geminiSample = `curl "${baseUrl}/v1beta/models/<MODEL_NAME>:generateContent?key=<YOUR_API_KEY>" \\
  -H "Content-Type: application/json" \\
  -d '{
    "contents": [{"parts": [{"text": "Hello!"}]}]
  }'`

  const protocols = [
    {
      method: 'POST',
      path: '/v1/chat/completions',
      protocol: 'OpenAI',
      description: t('Chat completions, with streaming.'),
      streaming: true,
    },
    {
      method: 'POST',
      path: '/v1/responses',
      protocol: 'OpenAI Responses',
      description: t('Responses API, including retrieval and WebSocket.'),
      streaming: true,
    },
    {
      method: 'POST',
      path: '/v1/messages',
      protocol: 'Claude',
      description: t('Native Claude Messages API, with streaming.'),
      streaming: true,
    },
    {
      method: 'POST',
      path: '/v1beta/models/{model}:generateContent',
      protocol: 'Gemini',
      description: t('Native Gemini API, with :streamGenerateContent.'),
    },
  ]

  return (
    <DocsSection
      id={DOCS_SECTION_IDS.modelIntegration}
      level={1}
      title={t('Model integration')}
      description={t(
        'Call the gateway with the protocol your client already uses. The base URL is the site origin, and OpenAI-compatible routes live under /v1.'
      )}
    >
      <p className='text-muted-foreground text-sm leading-relaxed'>
        {t(
          'One API key works across protocols; the gateway converts each request to the format the selected model uses upstream. The legacy /v1/completions route, embeddings, rerank, images, audio, tasks, and videos are served under /v1 as well.'
        )}
      </p>
      <p className='text-sm font-medium'>{t('Protocol compatibility')}</p>
      <DocsEndpointTable rows={protocols} />
      <p className='text-sm font-medium'>{t('Authentication')}</p>
      <ul className='text-muted-foreground list-disc space-y-1 pl-5 text-sm leading-relaxed'>
        <li>
          {t(
            'Send Authorization: Bearer <API key> on /v1 endpoints. The value is an API key created in the console.'
          )}
        </li>
        <li>
          {t(
            '/v1/messages and /v1/models also accept x-api-key with anthropic-version: 2023-06-01, which is what the Anthropic SDKs send; a Bearer token works too.'
          )}
        </li>
        <li>
          {t(
            'Gemini-native requests under /v1beta accept the key as ?key=<API key> or in the x-goog-api-key header.'
          )}
        </li>
      </ul>
      <p className='text-sm font-medium'>{t('SDK setup')}</p>
      <ul className='text-muted-foreground list-disc space-y-1 pl-5 text-sm leading-relaxed'>
        <li>
          {t(
            'OpenAI Python and JavaScript SDKs: set base_url (Python) or baseURL (JavaScript) to {{url}}; chat, responses, embeddings, images, and audio calls then go through this gateway.',
            { url: `${baseUrl}/v1` }
          )}
        </li>
        <li>
          {t(
            'Anthropic Python and JavaScript SDKs: set base_url to {{url}} and call client.messages.create(); the SDK sends the Claude authentication headers for you.',
            { url: baseUrl }
          )}
        </li>
        <li>
          {t(
            'Google Generative AI SDK: point the client at this site and use the native /v1beta paths. When the SDK does not expose a base URL, call the REST routes or use an OpenAI-compatible client instead.'
          )}
        </li>
      </ul>
      <p className='text-sm font-medium'>{t('Choosing a model')}</p>
      <ul className='text-muted-foreground list-disc space-y-1 pl-5 text-sm leading-relaxed'>
        <li>
          {t(
            'The model value must be a name shown in Models & pricing; a model outside your group or key limits returns 404 or 403.'
          )}
        </li>
        <li>
          {t(
            'A key can be restricted by group, model list, IP allowlist, and expiry. Auto-group keys try their groups in order until one is available.'
          )}
        </li>
        <li>
          {t(
            'The model detail page in the model catalog lists endpoints and parameters; prices differ by group.'
          )}
        </li>
      </ul>
      <p className='text-sm font-medium'>{t('Capabilities and caveats')}</p>
      <ul className='text-muted-foreground list-disc space-y-1 pl-5 text-sm leading-relaxed'>
        <li>
          {t(
            'Streaming uses stream: true. Tool calling, vision, JSON mode, and reasoning parameters depend on the model; check the model detail page before you rely on them.'
          )}
        </li>
        <li>
          {t(
            'Some models bill per request, image, or second instead of per token; the Billing section covers how usage is metered.'
          )}
        </li>
        <li>
          {t(
            'Reuse connections, set client timeouts, and handle 429 and 5xx responses with backoff. Concurrency & rate limits explains when a 429 is expected.'
          )}
        </li>
      </ul>
      <p className='text-sm font-medium'>{t('Copy-paste samples')}</p>
      <DocsCode code={curlSample} language='bash' title='cURL' />
      <DocsCode code={openaiSample} language='python' title='OpenAI Python' />
      <DocsCode code={anthropicSample} language='python' title='Anthropic' />
      <DocsCode code={geminiSample} language='bash' title='Gemini cURL' />
      <DocsCallout tone='warning' title={t('Keep your key secret')}>
        <p>
          {t(
            'Replace <YOUR_API_KEY> with an API key created in the console, store it in an environment variable such as $NEW_API_KEY, and never commit a real key.'
          )}
        </p>
        <div className='mt-2'>
          <Link to='/keys' className='text-primary underline'>
            {t('Open API keys')}
          </Link>
        </div>
      </DocsCallout>
    </DocsSection>
  )
}
