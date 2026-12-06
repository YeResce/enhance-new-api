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

type ApiAuthProps = {
  baseUrl: string
}

export function ApiAuth(props: ApiAuthProps) {
  const { t } = useTranslation()

  const headers = [
    {
      name: 'Authorization',
      type: 'string',
      description: t(
        'Bearer <API key>, required for /v1/* routes and GET /api/usage/token/ unless a protocol-specific header below is accepted.'
      ),
    },
    {
      name: 'x-api-key',
      type: 'string',
      description: t(
        'Anthropic-style key header accepted by POST /v1/messages and GET /v1/models.'
      ),
    },
    {
      name: 'anthropic-version',
      type: 'string',
      description: t(
        'Send 2023-06-01 together with x-api-key on the Claude-compatible routes.'
      ),
    },
    {
      name: 'x-goog-api-key',
      type: 'string',
      description: t(
        'Gemini-style key header accepted by the native /v1beta/models routes; the ?key= query parameter also works there.'
      ),
    },
    {
      name: 'Content-Type',
      type: 'string',
      description: t(
        'Send application/json for JSON requests, or multipart/form-data for supported uploads.'
      ),
    },
  ]

  const example = `curl ${props.baseUrl}/v1/models \\
  -H "Authorization: Bearer $NEW_API_KEY"`

  return (
    <section className='space-y-3'>
      <h3 className='text-base font-semibold'>{t('Authentication')}</h3>
      <p className='text-muted-foreground text-sm leading-relaxed'>
        {t(
          'Every request is authenticated with an API key created in the console. Send the key in the Authorization header, or use the protocol-specific header your client already sends.'
        )}
      </p>
      <DocsFieldTable rows={headers} />
      <DocsCallout tone='note' title={t('Base URL')}>
        <p>
          {t(
            'The administrator-configured server address is used when set; otherwise requests go to the origin of this site. The examples below use {{baseUrl}}.',
            { baseUrl: props.baseUrl }
          )}
        </p>
      </DocsCallout>
      <DocsCallout tone='tip' title={t('Browser clients')}>
        <p>
          {t(
            'CORS is enabled, so browser applications may call the API directly. The gateway also returns the X-New-Api-Version response header for diagnostics.'
          )}
        </p>
      </DocsCallout>
      <DocsCode code={example} language='bash' title='cURL' />
    </section>
  )
}
