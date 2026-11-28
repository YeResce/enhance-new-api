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
import { useTranslation } from 'react-i18next'

import { ArcoCard } from '@/components/arco'
import { ErrorState } from '@/components/error-state'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

interface PanelWrapperProps {
  title: ReactNode
  icon?: ReactNode
  description?: ReactNode
  loading?: boolean
  empty?: boolean
  emptyMessage?: string
  /** A failed request shows an inline error with a retry action. */
  error?: boolean
  errorDescription?: string
  onRetry?: () => void
  /** Height reserved for the loading, error and empty states. */
  height?: string
  className?: string
  contentClassName?: string
  headerActions?: ReactNode
  children?: ReactNode
}

/**
 * Arco-framed panel used by the informational overview cards (API info,
 * announcements, FAQ, uptime). Owns the loading, error and empty states so
 * each caller only renders its list.
 */
export function PanelWrapper(props: PanelWrapperProps) {
  const { t } = useTranslation()
  const height = props.height ?? 'h-64'
  const bodyClassName = cn(
    !props.contentClassName && 'p-4',
    props.contentClassName
  )
  const header = {
    title: props.title,
    description: props.description,
    icon: props.icon,
    extra: props.headerActions,
    flush: true as const,
    className: props.className,
  }

  if (props.loading) {
    return (
      <ArcoCard {...header} bodyClassName='p-4'>
        <Skeleton className={cn('w-full', height)} />
      </ArcoCard>
    )
  }

  if (props.error) {
    return (
      <ArcoCard {...header} bodyClassName='p-4'>
        <ErrorState
          title={t('Failed to load data')}
          description={props.errorDescription}
          onRetry={props.onRetry}
          className='min-h-40'
        />
      </ArcoCard>
    )
  }

  if (props.empty) {
    return (
      <ArcoCard {...header}>
        <div
          className={cn(
            'text-muted-foreground flex items-center justify-center text-sm',
            height
          )}
        >
          {props.emptyMessage ?? t('No data available')}
        </div>
      </ArcoCard>
    )
  }

  return (
    <ArcoCard {...header}>
      <div className={cn('flex min-w-0 flex-col', bodyClassName)}>
        {props.children}
      </div>
    </ArcoCard>
  )
}
