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
import { Link } from '@tanstack/react-router'
import { CircleCheck } from 'lucide-react'

import { cn } from '@/lib/utils'

import type { SetupStep } from './setup-guide-types'

export function SetupGuideStepRow(props: {
  step: SetupStep
  index: number
  isLast: boolean
}) {
  const StepIcon = props.step.icon

  return (
    <li className='relative flex gap-3'>
      {!props.isLast && (
        <span
          className='bg-border absolute top-8 bottom-0 left-[13px] w-px'
          aria-hidden='true'
        />
      )}
      <span
        className={cn(
          'relative z-10 mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold',
          props.step.completed
            ? 'bg-success/10 text-success'
            : 'bg-muted text-muted-foreground'
        )}
        aria-hidden='true'
      >
        {props.step.completed ? (
          <CircleCheck className='size-4' />
        ) : (
          props.index + 1
        )}
      </span>

      <Link
        to={props.step.to}
        className='group hover:border-primary/40 hover:bg-primary/[0.03] focus-visible:ring-ring/60 flex min-w-0 flex-1 items-center gap-2.5 rounded-md border border-transparent px-2 py-1.5 transition-colors outline-none focus-visible:ring-2'
      >
        <span className='flex min-w-0 flex-1 flex-col'>
          <span className='text-foreground group-hover:text-primary truncate text-sm font-medium transition-colors'>
            {props.step.title}
          </span>
          <span className='text-muted-foreground truncate text-xs'>
            {props.step.description}
          </span>
        </span>
        <StepIcon
          className='text-muted-foreground/70 size-4 shrink-0'
          aria-hidden='true'
        />
      </Link>
    </li>
  )
}
