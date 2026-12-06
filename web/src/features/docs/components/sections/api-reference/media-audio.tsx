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

type ApiAudioProps = {
  baseUrl: string
}

export function ApiAudio(props: ApiAudioProps) {
  const { t } = useTranslation()

  const speechFields = [
    {
      name: 'model',
      type: 'string',
      required: true,
      description: t('Speech model name from Models & pricing.'),
    },
    {
      name: 'input',
      type: 'string',
      required: true,
      description: t('Text to synthesize.'),
    },
    {
      name: 'voice',
      type: 'string',
      required: true,
      description: t('Voice name offered by the model.'),
    },
    {
      name: 'response_format',
      type: 'string',
      description: t('Audio container to return.'),
    },
    {
      name: 'speed',
      type: 'number',
      description: t('Speech speed, when the model supports it.'),
    },
  ]

  const transcriptionFields = [
    {
      name: 'file',
      type: 'file',
      required: true,
      description: t('Audio file to transcribe.'),
    },
    {
      name: 'model',
      type: 'string',
      required: true,
      description: t('Transcription model name from Models & pricing.'),
    },
    {
      name: 'language',
      type: 'string',
      description: t('Language hint for the audio.'),
    },
    {
      name: 'prompt',
      type: 'string',
      description: t('Optional guidance for the transcription.'),
    },
    {
      name: 'response_format',
      type: 'string',
      description: t('Return plain text or a JSON document.'),
    },
  ]

  const translationFields = [
    {
      name: 'file',
      type: 'file',
      required: true,
      description: t('Audio file to translate.'),
    },
    {
      name: 'model',
      type: 'string',
      required: true,
      description: t('Translation model name from Models & pricing.'),
    },
    {
      name: 'prompt',
      type: 'string',
      description: t('Optional guidance for the translation.'),
    },
  ]

  return (
    <section className='space-y-3'>
      <h3 className='text-base font-semibold'>{t('Audio')}</h3>
      <p className='text-muted-foreground text-sm leading-relaxed'>
        {t(
          'POST /v1/audio/speech returns audio bytes directly. POST /v1/audio/transcriptions and POST /v1/audio/translations return text or JSON, depending on response_format.'
        )}
      </p>
      <p className='text-sm font-medium'>{t('Text to speech')}</p>
      <DocsFieldTable rows={speechFields} />
      <p className='text-sm font-medium'>{t('Transcriptions')}</p>
      <DocsFieldTable rows={transcriptionFields} />
      <p className='text-sm font-medium'>{t('Translations')}</p>
      <DocsFieldTable rows={translationFields} />
      <DocsCallout tone='note' title={t('Multipart uploads')}>
        <p>
          {t(
            'Audio uploads use multipart/form-data. The text-to-speech route takes JSON and returns bytes, so request it with an HTTP client that can write a binary response.'
          )}
        </p>
        <p>
          {t('The routes are served under {{url}}.', {
            url: `${props.baseUrl}/v1/audio`,
          })}
        </p>
      </DocsCallout>
    </section>
  )
}
