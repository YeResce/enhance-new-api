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
import { useTranslation } from 'react-i18next'

import { cn } from '@/lib/utils'

import { DOCS_NAV, normalizeDocsPath } from '../lib/nav'

export function DocsSidebar() {
  const { t } = useTranslation()
  const routerState = useRouterState()
  const current = normalizeDocsPath(routerState.location.pathname)

  return (
    <nav aria-label={t('Documentation')}>
      <p className='text-muted-foreground mb-2 hidden text-xs font-semibold tracking-wide uppercase lg:block'>
        {t('Documentation')}
      </p>
      <ul className='flex gap-1 overflow-x-auto pb-1 lg:flex-col lg:gap-0.5 lg:overflow-visible lg:pb-0'>
        {DOCS_NAV.map((item) => {
          const active = normalizeDocsPath(item.path) === current
          return (
            <li key={item.path} className='shrink-0 lg:w-full'>
              <Link
                to={item.path}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'block rounded-md px-3 py-1.5 text-sm whitespace-nowrap transition-colors lg:whitespace-normal',
                  active
                    ? 'bg-primary/10 text-primary font-medium'
                    : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                )}
              >
                {t(item.label)}
              </Link>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
