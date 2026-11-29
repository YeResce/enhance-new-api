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
import type { ReactNode } from 'react'

import { cn } from '@/lib/utils'

export interface ArcoSegmentedOption<T extends string> {
  value: T
  label: ReactNode
  icon?: ReactNode
  title?: string
}

interface ArcoSegmentedProps<T extends string> {
  value: T
  options: ReadonlyArray<ArcoSegmentedOption<T>>
  onChange: (value: T) => void
  /** Accessible name for the group; also used as the visible label when set. */
  label?: string
  size?: 'sm' | 'default'
  className?: string
}

/**
 * Arco Design segmented control: a gray track with the selected segment
 * lifted onto a white chip. Used for metric and range switches on charts.
 */
export function ArcoSegmented<T extends string>(props: ArcoSegmentedProps<T>) {
  const size = props.size ?? 'default'

  return (
    <div
      role='group'
      aria-label={props.label}
      className={cn(
        'bg-muted inline-flex shrink-0 items-center gap-0.5 rounded-sm border border-border p-0.5',
        props.className
      )}
    >
      {props.options.map((option) => {
        const isActive = option.value === props.value

        return (
          <button
            key={option.value}
            type='button'
            title={option.title}
            aria-pressed={isActive}
            onClick={() => props.onChange(option.value)}
            className={cn(
              'inline-flex items-center justify-center gap-1 rounded-sm font-medium transition-colors outline-none',
              'focus-visible:ring-ring/60 focus-visible:ring-2',
              size === 'sm' ? 'h-6 px-2 text-xs' : 'h-7 px-2.5 text-xs',
              isActive
                ? 'text-primary bg-card shadow-[var(--arco-shadow-1)]'
                : 'text-muted-foreground hover:text-foreground'
            )}
          >
            {option.icon}
            <span className='whitespace-nowrap'>{option.label}</span>
          </button>
        )
      })}
    </div>
  )
}
