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
import { AlertTriangle, Info, Lightbulb } from 'lucide-react'
import type { ReactNode } from 'react'

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { cn } from '@/lib/utils'

type DocsCalloutTone = 'note' | 'tip' | 'warning'

type DocsCalloutProps = {
  tone?: DocsCalloutTone
  title?: string
  children: ReactNode
}

const toneClasses: Record<DocsCalloutTone, string> = {
  note: 'border-border bg-muted/40',
  tip: 'border-emerald-500/30 bg-emerald-500/5 text-emerald-800 dark:text-emerald-300',
  warning:
    'border-amber-500/40 bg-amber-500/5 text-amber-800 dark:text-amber-300',
}

const toneIcons = {
  note: Info,
  tip: Lightbulb,
  warning: AlertTriangle,
} as const

export function DocsCallout(props: DocsCalloutProps) {
  const tone = props.tone ?? 'note'
  const Icon = toneIcons[tone]

  return (
    <Alert className={cn(toneClasses[tone])}>
      <Icon aria-hidden='true' />
      {props.title ? <AlertTitle>{props.title}</AlertTitle> : null}
      <AlertDescription className='text-current/90'>
        {props.children}
      </AlertDescription>
    </Alert>
  )
}
