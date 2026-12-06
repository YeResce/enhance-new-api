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

export function ApiErrors() {
  const { t } = useTranslation()

  const openaiError = `{
  "error": {
    "message": "Invalid API key",
    "type": "invalid_request_error",
    "param": "",
    "code": "invalid_api_key"
  }
}`

  return (
    <section className='space-y-3'>
      <h3 className='text-base font-semibold'>{t('Errors')}</h3>
      <p className='text-muted-foreground text-sm leading-relaxed'>
        {t(
          'OpenAI-compatible routes return an error object with message, type, param, and code. Error messages include a request id; include it in support tickets.'
        )}
      </p>
      <DocsCode code={openaiError} language='json' title='JSON' />
      <p className='text-muted-foreground text-sm leading-relaxed'>
        {t(
          'Claude routes return a different envelope: type set to error, with an error object containing type and message.'
        )}
      </p>
      <ul className='text-muted-foreground list-disc space-y-1 pl-5 text-sm leading-relaxed'>
        <li>
          <code className='font-mono text-xs'>400</code>{' '}
          {t('The request is invalid or its body is malformed.')}
        </li>
        <li>
          <code className='font-mono text-xs'>401</code>{' '}
          {t('The API key is missing or invalid.')}
        </li>
        <li>
          <code className='font-mono text-xs'>403</code>{' '}
          {t(
            'The account has insufficient quota (insufficient_user_quota) or is denied access.'
          )}
        </li>
        <li>
          <code className='font-mono text-xs'>404</code>{' '}
          {t('The model was not found or the route is unknown.')}
        </li>
        <li>
          <code className='font-mono text-xs'>429</code>{' '}
          {t(
            'The request was rate limited. Model limits return a JSON body with the window and cap; API-level limits may return an empty 429 with a Retry-After header.'
          )}
        </li>
        <li>
          <code className='font-mono text-xs'>500</code>{' '}
          {t('The gateway or upstream returned an upstream or parse error.')}
        </li>
        <li>
          <code className='font-mono text-xs'>501</code>{' '}
          {t('The requested feature is not implemented.')}
        </li>
        <li>
          <code className='font-mono text-xs'>503</code>{' '}
          {t('The system is temporarily overloaded; retry later.')}
        </li>
      </ul>
      <DocsCallout tone='tip' title={t('Retries')}>
        <p>
          {t(
            'Use exponential backoff with jitter and honor Retry-After when it is present. Do not retry non-idempotent task submissions blindly.'
          )}
        </p>
      </DocsCallout>
    </section>
  )
}
