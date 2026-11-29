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

export type ArcoTagTone =
  | 'primary'
  | 'success'
  | 'warning'
  | 'danger'
  | 'neutral'
  | 'cyan'
  | 'purple'
  | 'gold'

const TONE_CLASSES: Record<ArcoTagTone, string> = {
  primary: 'bg-primary/10 text-primary',
  success: 'bg-success/10 text-success',
  warning: 'bg-warning/10 text-warning',
  danger: 'bg-destructive/10 text-destructive',
  neutral: 'bg-muted text-muted-foreground',
  cyan: 'bg-chart-2/10 text-chart-2',
  purple: 'bg-chart-3/10 text-chart-3',
  gold: 'bg-chart-4/10 text-chart-4',
}

const DOT_CLASSES: Record<ArcoTagTone, string> = {
  primary: 'bg-primary',
  success: 'bg-success',
  warning: 'bg-warning',
  danger: 'bg-destructive',
  neutral: 'bg-neutral',
  cyan: 'bg-chart-2',
  purple: 'bg-chart-3',
  gold: 'bg-chart-4',
}

interface ArcoTagProps {
  children: ReactNode
  tone?: ArcoTagTone
  /** Leading status dot, as Arco uses for health and run states. */
  dot?: boolean
  className?: string
}

/**
 * Arco Design tag: 2px radius, tinted fill, no border, 12px label.
 */
export function ArcoTag(props: ArcoTagProps) {
  const tone = props.tone ?? 'neutral'

  return (
    <span
      className={cn(
        'inline-flex h-5 max-w-full shrink-0 items-center gap-1 rounded-sm border border-transparent px-1.5 text-xs leading-none font-medium',
        TONE_CLASSES[tone],
        props.className
      )}
    >
      {props.dot && (
        <span
          className={cn('size-1.5 shrink-0 rounded-full', DOT_CLASSES[tone])}
          aria-hidden='true'
        />
      )}
      <span className='truncate'>{props.children}</span>
    </span>
  )
}
