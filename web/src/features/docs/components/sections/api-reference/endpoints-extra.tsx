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

export function ApiEndpointsExtra() {
  const { t } = useTranslation()

  const rows = [
    {
      method: 'POST',
      path: '/v1/embeddings',
      protocol: 'OpenAI',
      description: t('Create embeddings for text input.'),
    },
    {
      method: 'POST',
      path: '/v1/engines/{model}/embeddings',
      protocol: 'Gemini',
      description: t('Legacy embedding path kept for compatibility.'),
    },
    {
      method: 'POST',
      path: '/v1/rerank',
      protocol: 'Rerank',
      description: t('Rerank documents against a query.'),
    },
    {
      method: 'POST',
      path: '/v1/moderations',
      protocol: 'OpenAI',
      description: t('Classify content with the moderation model.'),
    },
    {
      method: 'POST',
      path: '/v1/images/generations',
      protocol: 'OpenAI Images',
      description: t(
        'Generate images. The synchronous response is backed by a task.'
      ),
    },
    {
      method: 'POST',
      path: '/v1/images/edits',
      protocol: 'OpenAI Images',
      description: t('Edit images from JSON or multipart input.'),
    },
    {
      method: 'POST',
      path: '/v1/edits',
      protocol: 'OpenAI Images',
      description: t('Legacy image-edit format.'),
    },
    {
      method: 'POST',
      path: '/v1/audio/speech',
      protocol: 'OpenAI Audio',
      description: t('Text to speech.'),
    },
    {
      method: 'POST',
      path: '/v1/audio/transcriptions',
      protocol: 'OpenAI Audio',
      description: t('Speech to text.'),
    },
    {
      method: 'POST',
      path: '/v1/audio/translations',
      protocol: 'OpenAI Audio',
      description: t('Speech translation.'),
    },
    {
      method: 'GET',
      path: '/v1/realtime',
      protocol: 'OpenAI Realtime',
      description: t('WebSocket session for the realtime API.'),
    },
  ]

  return (
    <section className='space-y-3'>
      <h3 className='text-base font-semibold'>
        {t('Embeddings, media, and realtime')}
      </h3>
      <DocsEndpointTable rows={rows} />
      <DocsCallout tone='warning' title={t('Not implemented')}>
        <p>
          {t(
            'These paths are not exposed by the gateway: POST /v1/images/variations, the /v1/files* family, the /v1/fine-tunes* family, and DELETE /v1/models/{model}. Gemini :countTokens also returns 404.'
          )}
        </p>
      </DocsCallout>
    </section>
  )
}
