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
import { DocsEndpointTable } from '../../docs-endpoint-table'

export function ApiEndpoints() {
  const { t } = useTranslation()

  const rows = [
    {
      method: 'GET',
      path: '/v1/models',
      protocol: 'OpenAI',
      description: t(
        'List models available to the key. Native Claude or Gemini auth headers return the list in that protocol shape.'
      ),
    },
    {
      method: 'GET',
      path: '/v1/models/{model}',
      protocol: 'OpenAI',
      description: t('Retrieve one model entry.'),
    },
    {
      method: 'GET',
      path: '/v1beta/models',
      protocol: 'Gemini',
      description: t('List models in native Gemini format.'),
    },
    {
      method: 'GET',
      path: '/v1beta/openai/models',
      protocol: 'OpenAI',
      description: t('OpenAI-compatible model list for Gemini clients.'),
    },
    {
      method: 'POST',
      path: '/v1/chat/completions',
      protocol: 'OpenAI',
      description: t('Chat completions, with streaming.'),
      streaming: true,
    },
    {
      method: 'POST',
      path: '/v1/completions',
      protocol: 'OpenAI',
      description: t('Legacy text completions, with streaming.'),
      streaming: true,
    },
    {
      method: 'POST',
      path: '/v1/responses',
      protocol: 'OpenAI Responses',
      description: t(
        'Create a response. The same path also upgrades to a WebSocket when the client requests it.'
      ),
      streaming: true,
    },
    {
      method: 'GET',
      path: '/v1/responses',
      protocol: 'OpenAI Responses',
      description: t('WebSocket transport for responses.'),
    },
    {
      method: 'GET',
      path: '/v1/responses/{response_id}',
      protocol: 'OpenAI Responses',
      description: t('Retrieve a stored response.'),
    },
    {
      method: 'POST',
      path: '/v1/responses/compact',
      protocol: 'OpenAI Responses',
      description: t('Compact a conversation for context-window management.'),
    },
    {
      method: 'POST',
      path: '/v1/alpha/search',
      protocol: 'OpenAI',
      description: t(
        'Standalone web-search endpoint used by Codex-style clients.'
      ),
    },
    {
      method: 'POST',
      path: '/v1/tools/search',
      protocol: 'DeepSeek Tools',
      description: t('Search tool.'),
    },
    {
      method: 'POST',
      path: '/v1/tools/fetch',
      protocol: 'DeepSeek Tools',
      description: t('Fetch tool.'),
    },
    {
      method: 'POST',
      path: '/v1/messages',
      protocol: 'Claude',
      description: t('Anthropic Messages API, with streaming.'),
      streaming: true,
    },
    {
      method: 'POST',
      path: '/v1beta/models/{model}:generateContent',
      protocol: 'Gemini',
      description: t('Native Gemini content generation.'),
    },
    {
      method: 'POST',
      path: '/v1beta/models/{model}:streamGenerateContent',
      protocol: 'Gemini',
      description: t('Native Gemini streaming generation.'),
      streaming: true,
    },
  ]

  return (
    <section className='space-y-3'>
      <h3 className='text-base font-semibold'>{t('Generation endpoints')}</h3>
      <p className='text-muted-foreground text-sm leading-relaxed'>
        {t(
          'The gateway exposes one OpenAI-compatible API plus native Claude and Gemini endpoints. Which routes and models work depends on the channels and model permissions the administrator configured.'
        )}
      </p>
      <DocsEndpointTable rows={rows} />
      <DocsCallout tone='note' title={t('Same path, two transports')}>
        <p>
          {t(
            'GET and POST on /v1/responses serve different transports: HTTP JSON for creation and retrieval, and a WebSocket upgrade on GET when the client asks for it.'
          )}
        </p>
      </DocsCallout>
    </section>
  )
}
