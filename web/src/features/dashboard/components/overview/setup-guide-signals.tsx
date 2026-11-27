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
import { useTranslation } from 'react-i18next'

import { IconBadge } from '@/components/ui/icon-badge'
import { Skeleton } from '@/components/ui/skeleton'

import type { SetupSignal } from './setup-guide-types'

export function SetupSignalList(props: { signals: SetupSignal[] }) {
  const { t } = useTranslation()
  return (
    <dl className='border-border/70 divide-border/70 flex flex-col divide-y rounded-md border'>
      {props.signals.map((signal) => {
        const Icon = signal.icon

        return (
          <div
            key={signal.label}
            className='flex items-center justify-between gap-3 px-2.5 py-2'
          >
            <dt className='flex min-w-0 items-center gap-2'>
              <IconBadge tone={signal.tone} size='xs'>
                <Icon />
              </IconBadge>
              <span className='text-muted-foreground truncate text-xs'>
                {signal.label}
              </span>
            </dt>
            <dd className='text-foreground max-w-[55%] truncate text-xs font-medium'>
              {signal.loading ? (
                <Skeleton
                  className='h-3 w-20'
                  aria-label={t('Loading')}
                />
              ) : (
                signal.value
              )}
            </dd>
          </div>
        )
      })}
    </dl>
  )
}
