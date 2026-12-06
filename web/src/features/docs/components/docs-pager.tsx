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
import { Link, useRouterState } from '@tanstack/react-router'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { DOCS_NAV, normalizeDocsPath } from '../lib/nav'

export function DocsPager() {
  const { t } = useTranslation()
  const routerState = useRouterState()
  const current = normalizeDocsPath(routerState.location.pathname)
  const index = DOCS_NAV.findIndex(
    (item) => normalizeDocsPath(item.path) === current
  )
  if (index < 0) return null

  const previous = DOCS_NAV[index - 1]
  const next = DOCS_NAV[index + 1]

  return (
    <div className='border-border mt-12 flex items-stretch justify-between gap-3 border-t pt-6'>
      {previous ? (
        <Link
          to={previous.path}
          className='hover:bg-muted/60 focus-visible:ring-ring group flex min-w-0 items-center gap-2 rounded-lg px-2 py-1.5 transition-colors focus-visible:ring-2 focus-visible:outline-none'
        >
          <ChevronLeft
            aria-hidden='true'
            className='text-muted-foreground size-4 shrink-0'
          />
          <span className='min-w-0'>
            <span className='text-muted-foreground block text-xs'>
              {t('Previous')}
            </span>
            <span className='block truncate text-sm font-medium'>
              {t(previous.label)}
            </span>
          </span>
        </Link>
      ) : (
        <span />
      )}
      {next ? (
        <Link
          to={next.path}
          className='hover:bg-muted/60 focus-visible:ring-ring group ml-auto flex min-w-0 items-center gap-2 rounded-lg px-2 py-1.5 text-right transition-colors focus-visible:ring-2 focus-visible:outline-none'
        >
          <span className='min-w-0'>
            <span className='text-muted-foreground block text-xs'>
              {t('Next')}
            </span>
            <span className='block truncate text-sm font-medium'>
              {t(next.label)}
            </span>
          </span>
          <ChevronRight
            aria-hidden='true'
            className='text-muted-foreground size-4 shrink-0'
          />
        </Link>
      ) : null}
    </div>
  )
}
