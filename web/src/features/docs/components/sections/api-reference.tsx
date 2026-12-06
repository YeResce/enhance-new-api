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

import { useStatus } from '@/hooks/use-status'

import { DOCS_SECTION_IDS } from '../../constants'
import { resolveApiBaseUrl } from '../../lib/base-url'
import { DocsSection } from '../docs-section'
import { ApiAuth } from './api-reference/auth'
import { ApiChat } from './api-reference/chat'
import { ApiCompletions } from './api-reference/completions'
import { ApiEmbeddingsRerank } from './api-reference/embeddings-rerank'
import { ApiEndpoints } from './api-reference/endpoints'
import { ApiEndpointsExtra } from './api-reference/endpoints-extra'
import { ApiErrors } from './api-reference/errors'
import { ApiGemini } from './api-reference/gemini'
import { ApiAudio } from './api-reference/media-audio'
import { ApiImages } from './api-reference/media-images'
import { ApiMessages } from './api-reference/messages'
import { ApiMidjourney } from './api-reference/midjourney'
import { ApiModelsUsage } from './api-reference/models-usage'
import { ApiResponses } from './api-reference/responses'
import { ApiStreaming } from './api-reference/streaming'
import { ApiTasksVideos } from './api-reference/tasks-videos'

export function ApiReference() {
  const { t } = useTranslation()
  const { status } = useStatus()
  const baseUrl = resolveApiBaseUrl(status)

  return (
    <DocsSection
      id={DOCS_SECTION_IDS.apiReference}
      level={1}
      title={t('API reference')}
      description={t(
        'Authentication, the endpoint catalog, request and response fields, streaming transports, and error handling for the gateway API.'
      )}
    >
      <ApiAuth baseUrl={baseUrl} />
      <ApiEndpoints />
      <ApiEndpointsExtra />
      <ApiMidjourney />
      <ApiChat baseUrl={baseUrl} />
      <ApiCompletions baseUrl={baseUrl} />
      <ApiResponses baseUrl={baseUrl} />
      <ApiMessages baseUrl={baseUrl} />
      <ApiGemini baseUrl={baseUrl} />
      <ApiEmbeddingsRerank baseUrl={baseUrl} />
      <ApiImages baseUrl={baseUrl} />
      <ApiAudio baseUrl={baseUrl} />
      <ApiTasksVideos />
      <ApiModelsUsage baseUrl={baseUrl} />
      <ApiStreaming />
      <ApiErrors />
    </DocsSection>
  )
}
