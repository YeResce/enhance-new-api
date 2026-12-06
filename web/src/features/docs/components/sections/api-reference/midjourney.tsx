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

export function ApiMidjourney() {
  const { t } = useTranslation()

  const rows = [
    {
      method: 'POST',
      path: '/mj/submit/imagine',
      protocol: 'Midjourney',
      description: t('Submit an imagine task.'),
    },
    {
      method: 'POST',
      path: '/mj/submit/action',
      protocol: 'Midjourney',
      description: t('Apply a button action to an existing task.'),
    },
    {
      method: 'POST',
      path: '/mj/submit/shorten',
      protocol: 'Midjourney',
      description: t('Shorten a prompt.'),
    },
    {
      method: 'POST',
      path: '/mj/submit/modal',
      protocol: 'Midjourney',
      description: t('Submit a modal form value.'),
    },
    {
      method: 'POST',
      path: '/mj/submit/change',
      protocol: 'Midjourney',
      description: t('Change task parameters.'),
    },
    {
      method: 'POST',
      path: '/mj/submit/simple-change',
      protocol: 'Midjourney',
      description: t('Apply a simple parameter change.'),
    },
    {
      method: 'POST',
      path: '/mj/submit/describe',
      protocol: 'Midjourney',
      description: t('Describe an image as a prompt.'),
    },
    {
      method: 'POST',
      path: '/mj/submit/blend',
      protocol: 'Midjourney',
      description: t('Blend images into a new task.'),
    },
    {
      method: 'POST',
      path: '/mj/submit/edits',
      protocol: 'Midjourney',
      description: t('Edit an image.'),
    },
    {
      method: 'POST',
      path: '/mj/submit/video',
      protocol: 'Midjourney',
      description: t('Create a video task.'),
    },
    {
      method: 'GET',
      path: '/mj/image/{id}',
      protocol: 'Midjourney',
      description: t('Fetch a generated image.'),
    },
    {
      method: 'GET',
      path: '/mj/task/{id}/fetch',
      protocol: 'Midjourney',
      description: t('Fetch the result of a task.'),
    },
    {
      method: 'POST',
      path: '/mj/task/list-by-condition',
      protocol: 'Midjourney',
      description: t('List tasks by condition.'),
    },
  ]

  return (
    <section className='space-y-3'>
      <h3 className='text-base font-semibold'>{t('Midjourney routes')}</h3>
      <p className='text-muted-foreground text-sm leading-relaxed'>
        {t(
          'Midjourney tasks use their own route family instead of the /v1 API. Submit a task, then poll it with the task fetch endpoint.'
        )}
      </p>
      <DocsEndpointTable rows={rows} />
      <DocsCallout tone='note' title={t('Mode routing')}>
        <p>
          {t(
            'When Midjourney mode routing is configured, the same routes are served under a /{mode}/mj/... prefix. Ask the administrator whether a mode prefix applies to your key.'
          )}
        </p>
      </DocsCallout>
    </section>
  )
}
