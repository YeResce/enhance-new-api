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
import { DocsFieldTable } from '../../docs-field-table'

type ApiImagesProps = {
  baseUrl: string
}

export function ApiImages(props: ApiImagesProps) {
  const { t } = useTranslation()

  const generationFields = [
    {
      name: 'model',
      type: 'string',
      required: true,
      description: t('Image model name from Models & pricing.'),
    },
    {
      name: 'prompt',
      type: 'string',
      required: true,
      description: t('Text description of the image to generate.'),
    },
    {
      name: 'n',
      type: 'integer',
      description: t('Number of images to generate.'),
    },
    {
      name: 'size',
      type: 'string',
      description: t('Requested output size, when the model supports it.'),
    },
    {
      name: 'quality',
      type: 'string',
      description: t('Requested quality, when the model supports it.'),
    },
    {
      name: 'response_format',
      type: 'string',
      description: t('Return a url or b64_json payload.'),
    },
  ]

  const editFields = [
    {
      name: 'model',
      type: 'string',
      required: true,
      description: t('Image model name from Models & pricing.'),
    },
    {
      name: 'image',
      type: 'file | string',
      required: true,
      description: t('Image file or URL to edit.'),
    },
    {
      name: 'prompt',
      type: 'string',
      required: true,
      description: t('Edit instructions.'),
    },
    {
      name: 'mask',
      type: 'file',
      description: t('Optional mask that marks the area to edit.'),
    },
    {
      name: 'n',
      type: 'integer',
      description: t('Number of images to return.'),
    },
    {
      name: 'size',
      type: 'string',
      description: t('Requested output size, when the model supports it.'),
    },
  ]

  return (
    <section className='space-y-3'>
      <h3 className='text-base font-semibold'>{t('Images')}</h3>
      <p className='text-muted-foreground text-sm leading-relaxed'>
        {t(
          'POST /v1/images/generations returns a synchronous task-backed response with created and data entries containing a url or b64_json value, plus an optional revised_prompt.'
        )}
      </p>
      <DocsFieldTable rows={generationFields} />
      <p className='text-sm font-medium'>{t('Image edits')}</p>
      <p className='text-muted-foreground text-sm leading-relaxed'>
        {t(
          'POST /v1/images/edits accepts JSON or multipart input. POST /v1/edits keeps the legacy image-edit format for older clients.'
        )}
      </p>
      <DocsFieldTable rows={editFields} />
      <DocsCallout tone='note' title={t('Base URL')}>
        <p>
          {t(
            'Image requests use {{url}} with the same Authorization header as text requests. Models differ in which sizes, qualities, and edit inputs they accept.',
            { url: `${props.baseUrl}/v1/images/generations` }
          )}
        </p>
      </DocsCallout>
    </section>
  )
}
