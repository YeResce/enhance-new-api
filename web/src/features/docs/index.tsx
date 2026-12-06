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
import { useQuery } from '@tanstack/react-query'
import { Outlet } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'

import { PublicLayout } from '@/components/layout'
import { RichContent } from '@/components/rich-content'
import { isHttpUrl, isLikelyHtml } from '@/lib/content-format'
import { requireServerSuccess } from '@/lib/server-error-message'

import { getDocsContent } from './api'
import { DocsPager } from './components/docs-pager'
import { DocsSidebar } from './components/docs-sidebar'

export function DocsLayout() {
  const { t } = useTranslation()
  const { data } = useQuery({
    queryKey: ['docs-content'],
    queryFn: async () => requireServerSuccess(await getDocsContent()),
  })

  const rawContent = data?.data?.trim() ?? ''
  if (rawContent) {
    if (isHttpUrl(rawContent)) {
      return (
        <PublicLayout showMainContainer={false}>
          <iframe
            src={rawContent}
            className='h-[calc(100vh-3.5rem)] w-full border-0'
            title={t('Documentation')}
            sandbox='allow-forms allow-popups allow-popups-to-escape-sandbox allow-scripts'
          />
        </PublicLayout>
      )
    }

    if (isLikelyHtml(rawContent)) {
      return (
        <PublicLayout showMainContainer={false}>
          <RichContent
            mode='html'
            htmlVariant='isolated'
            content={rawContent}
            className='prose-neutral dark:prose-invert max-w-none'
          />
        </PublicLayout>
      )
    }

    return (
      <PublicLayout>
        <div className='mx-auto max-w-4xl px-4 py-8'>
          <RichContent
            mode='markdown'
            content={rawContent}
            className='prose-neutral dark:prose-invert max-w-none'
          />
        </div>
      </PublicLayout>
    )
  }

  return (
    <PublicLayout>
      <div className='mx-auto w-full max-w-7xl'>
        <div className='lg:grid lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-10'>
          <aside className='mb-6 lg:mb-0'>
            <div className='lg:sticky lg:top-24'>
              <DocsSidebar />
            </div>
          </aside>
          <div className='min-w-0 max-w-3xl'>
            <Outlet />
            <DocsPager />
          </div>
        </div>
      </div>
    </PublicLayout>
  )
}
