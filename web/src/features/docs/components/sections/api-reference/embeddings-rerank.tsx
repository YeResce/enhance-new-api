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

import { DocsFieldTable } from '../../docs-field-table'

type ApiEmbeddingsRerankProps = {
  baseUrl: string
}

export function ApiEmbeddingsRerank(props: ApiEmbeddingsRerankProps) {
  const { t } = useTranslation()

  const embeddingFields = [
    {
      name: 'model',
      type: 'string',
      required: true,
      description: t('Embedding model name from Models & pricing.'),
    },
    {
      name: 'input',
      type: 'string | string[]',
      required: true,
      description: t('Text or list of texts to embed.'),
    },
    {
      name: 'encoding_format',
      type: 'string',
      description: t('Encoding of the returned vector.'),
    },
    {
      name: 'dimensions',
      type: 'integer',
      description: t(
        'Requested vector size, for models that allow it. Availability depends on the model.'
      ),
    },
  ]

  const rerankFields = [
    {
      name: 'model',
      type: 'string',
      required: true,
      description: t('Rerank model name from Models & pricing.'),
    },
    {
      name: 'query',
      type: 'string',
      required: true,
      description: t('Query to rank the documents against.'),
    },
    {
      name: 'documents',
      type: 'string[]',
      required: true,
      description: t('Documents to rerank.'),
    },
    {
      name: 'top_n',
      type: 'integer',
      description: t('Number of results to return.'),
    },
    {
      name: 'return_documents',
      type: 'boolean',
      description: t('Include the document text in each result.'),
    },
  ]

  return (
    <section className='space-y-3'>
      <h3 className='text-base font-semibold'>{t('Embeddings and rerank')}</h3>
      <p className='text-muted-foreground text-sm leading-relaxed'>
        {t(
          'POST /v1/embeddings returns a standard OpenAI list object: object and data entries with object, index, and embedding, plus model and usage. POST /v1/engines/{model}/embeddings keeps the legacy Gemini embedding path working.'
        )}
      </p>
      <DocsFieldTable rows={embeddingFields} />
      <p className='text-sm font-medium'>{t('Rerank')}</p>
      <p className='text-muted-foreground text-sm leading-relaxed'>
        {t(
          'POST /v1/rerank returns results entries with index, relevance_score, and optionally document. Usage is reported alongside the results.'
        )}
      </p>
      <DocsFieldTable rows={rerankFields} />
      <p className='text-muted-foreground text-sm leading-relaxed'>
        {t(
          'Embedding and rerank requests are sent to the base URL with the /v1 prefix, for example {{url}}.',
          { url: `${props.baseUrl}/v1/embeddings` }
        )}
      </p>
    </section>
  )
}
