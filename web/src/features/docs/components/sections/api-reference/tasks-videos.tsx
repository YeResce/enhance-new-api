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
import { DocsSteps } from '../../docs-steps'

export function ApiTasksVideos() {
  const { t } = useTranslation()

  const rows = [
    {
      method: 'POST',
      path: '/v1/tasks/{key}',
      protocol: 'Task plugin',
      description: t(
        'Submit a task for a task model. The body is JSON or multipart depending on the model.'
      ),
    },
    {
      method: 'GET',
      path: '/v1/tasks/{key}',
      protocol: 'Task plugin',
      description: t('Query task status and result.'),
    },
    {
      method: 'GET',
      path: '/v1/tasks/{key}/artifacts',
      protocol: 'Task plugin',
      description: t('List artifacts produced by a task.'),
    },
    {
      method: 'GET',
      path: '/v1/tasks/{key}/artifacts/{artifact_key}/content',
      protocol: 'Task plugin',
      description: t('Download artifact content as bytes.'),
    },
    {
      method: 'POST',
      path: '/v1/videos',
      protocol: 'OpenAI Video',
      description: t('Create a video task.'),
    },
    {
      method: 'GET',
      path: '/v1/videos/{task_id}',
      protocol: 'OpenAI Video',
      description: t('Retrieve video task status.'),
    },
    {
      method: 'GET',
      path: '/v1/videos/{task_id}/content',
      protocol: 'OpenAI Video',
      description: t('Download video content. HEAD is also supported.'),
    },
    {
      method: 'POST',
      path: '/v1/videos/{video_id}/remix',
      protocol: 'OpenAI Video',
      description: t('Remix an existing video.'),
    },
    {
      method: 'GET',
      path: '/v1/video/generations/{task_id}',
      protocol: 'Legacy video',
      description: t('Query a legacy video generation.'),
    },
  ]

  return (
    <section className='space-y-3'>
      <h3 className='text-base font-semibold'>{t('Tasks and videos')}</h3>
      <p className='text-muted-foreground text-sm leading-relaxed'>
        {t(
          'Long-running generation uses tasks. Submitting returns a task id and status; poll the task until it reaches a terminal state, then read the result or download its artifacts.'
        )}
      </p>
      <DocsEndpointTable rows={rows} />
      <DocsSteps
        steps={[
          {
            title: t('Submit the task'),
            description: t(
              'Send the model together with its model-specific fields. The response returns a task id and status. Video creation returns the OpenAI video object.'
            ),
          },
          {
            title: t('Poll the task'),
            description: t(
              'Query the task with the returned key until it reports a terminal status. Do not retry a non-idempotent submission blindly.'
            ),
          },
          {
            title: t('Collect the result'),
            description: t(
              'Read the result from the task response, or download artifacts and video content from the dedicated content endpoints.'
            ),
          },
        ]}
      />
      <DocsCallout tone='warning' title={t('Model-specific parameters')}>
        <p>
          {t(
            'Task and video request bodies are defined by each model. Check the model entry in Models & pricing for the parameters it accepts before sending a request.'
          )}
        </p>
      </DocsCallout>
    </section>
  )
}
