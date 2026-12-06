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

export type DocsStep = {
  title: string
  description?: ReactNode
}

type DocsStepsProps = {
  steps: DocsStep[]
}

export function DocsSteps(props: DocsStepsProps) {
  return (
    <ol className='space-y-3'>
      {props.steps.map((step, index) => (
        <li key={step.title} className='flex gap-3'>
          <span className='bg-primary/10 text-primary flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold'>
            {index + 1}
          </span>
          <div className='min-w-0 space-y-1'>
            <p className='text-sm font-medium'>{step.title}</p>
            {step.description ? (
              <div className='text-muted-foreground text-sm leading-relaxed'>
                {step.description}
              </div>
            ) : null}
          </div>
        </li>
      ))}
    </ol>
  )
}
