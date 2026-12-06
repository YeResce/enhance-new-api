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

export function ApiStreaming() {
  const { t } = useTranslation()

  const sse = `HTTP/1.1 200 OK
Content-Type: text/event-stream

data: {"id":"chatcmpl-123","object":"chat.completion.chunk","choices":[{"index":0,"delta":{"role":"assistant","content":"Hel"}}]}

data: {"id":"chatcmpl-123","object":"chat.completion.chunk","choices":[{"index":0,"delta":{"content":"lo"}}]}

data: [DONE]`

  return (
    <section className='space-y-3'>
      <h3 className='text-base font-semibold'>{t('Streaming')}</h3>
      <p className='text-muted-foreground text-sm leading-relaxed'>
        {t(
          'OpenAI-compatible streaming responses use text/event-stream. Each line starts with data: followed by a JSON chunk, and the stream ends with data: [DONE].'
        )}
      </p>
      <DocsCode code={sse} language='bash' title='SSE' />
      <ul className='text-muted-foreground list-disc space-y-1 pl-5 text-sm leading-relaxed'>
        <li>
          {t(
            'Chat completions emit chat.completion.chunk objects. A final usage chunk is sent only when stream_options.include_usage is true.'
          )}
        </li>
        <li>
          {t(
            'The Responses API emits typed events such as response.created and response.output_text.delta instead of plain deltas.'
          )}
        </li>
        <li>
          {t(
            'Claude messages stream message_start, content_block_delta, and message_stop events.'
          )}
        </li>
        <li>
          {t(
            'Gemini :streamGenerateContent emits chunked JSON with candidates and usageMetadata.'
          )}
        </li>
      </ul>
      <DocsCallout tone='note' title={t('WebSocket transports')}>
        <p>
          {t(
            'GET /v1/responses and GET /v1/realtime upgrade to WebSocket when the client requests it. The WebSocket subprotocol may carry the API key, so follow your client library documentation for the authentication form it sends.'
          )}
        </p>
      </DocsCallout>
    </section>
  )
}
