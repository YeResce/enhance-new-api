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
import { Link2 } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { cn } from '@/lib/utils'

type DocsSectionProps = {
  id: string
  title: string
  description?: ReactNode
  className?: string
  level?: 1 | 2
  children: ReactNode
}

export function DocsSection(props: DocsSectionProps) {
  const { t } = useTranslation()
  const Heading = props.level === 1 ? 'h1' : 'h2'

  return (
    <section id={props.id} className={cn('scroll-mt-24', props.className)}>
      <div className='flex items-start justify-between gap-3'>
        <Heading
          className={cn(
            'font-semibold tracking-tight',
            props.level === 1 ? 'text-3xl' : 'text-2xl'
          )}
        >
          {props.title}
        </Heading>
        <a
          href={`#${props.id}`}
          aria-label={t('Link to this section')}
          title={t('Link to this section')}
          className='text-muted-foreground hover:text-foreground focus-visible:ring-ring mt-1 rounded-md p-1 transition-colors focus-visible:ring-2 focus-visible:outline-none'
        >
          <Link2 className='size-4' aria-hidden='true' />
        </a>
      </div>
      {props.description ? (
        <p className='text-muted-foreground mt-2 text-sm leading-relaxed'>
          {props.description}
        </p>
      ) : null}
      <div className='mt-4 space-y-4'>{props.children}</div>
    </section>
  )
}
