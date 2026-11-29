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
import type { ComponentProps, ReactNode } from 'react'

import { cn } from '@/lib/utils'

export interface ArcoCardProps extends Omit<
  ComponentProps<'section'>,
  'title'
> {
  /** Card heading. Rendered as `<h3>` so panels stay in the page outline. */
  title?: ReactNode
  /** Secondary line under the title. */
  description?: ReactNode
  /** Leading tile in the header, usually an `<IconBadge>`. */
  icon?: ReactNode
  /** Trailing header slot: filters, refresh buttons, links. */
  extra?: ReactNode
  size?: 'default' | 'sm'
  /** Remove body padding — for tables, lists and charts that bleed. */
  flush?: boolean
  hoverable?: boolean
  headerClassName?: string
  bodyClassName?: string
}

/**
 * Arco Design card: a flat surface split by a hairline border, a 48px header
 * with a divider, and only the 1px elevation Arco uses for resting panels.
 */
export function ArcoCard(props: ArcoCardProps) {
  const {
    title,
    description,
    icon,
    extra,
    size = 'default',
    flush = false,
    hoverable = false,
    headerClassName,
    bodyClassName,
    className,
    children,
    ...rest
  } = props
  const hasHeader = title != null || extra != null

  return (
    <section
      className={cn(
        'bg-card text-card-foreground flex min-w-0 flex-col overflow-hidden rounded-md border border-border shadow-[var(--arco-shadow-1)]',
        hoverable && 'hover:border-primary/40',
        className
      )}
      {...rest}
    >
      {hasHeader && (
        <header
          className={cn(
            'flex shrink-0 items-center gap-2 border-b px-3.5',
            size === 'sm' ? 'h-9' : 'h-11',
            headerClassName
          )}
        >
          {icon}
          <div className='flex min-w-0 flex-1 flex-col justify-center'>
            <h3 className='text-foreground truncate text-sm leading-5 font-semibold'>
              {title}
            </h3>
            {description != null && (
              <p className='text-muted-foreground truncate text-xs leading-4'>
                {description}
              </p>
            )}
          </div>
          {extra != null && (
            <div className='flex shrink-0 items-center gap-1.5'>{extra}</div>
          )}
        </header>
      )}
      <div
        className={cn(
          'flex min-w-0 flex-1 flex-col',
          !flush && (size === 'sm' ? 'p-2.5' : 'p-3.5'),
          bodyClassName
        )}
      >
        {children}
      </div>
    </section>
  )
}
