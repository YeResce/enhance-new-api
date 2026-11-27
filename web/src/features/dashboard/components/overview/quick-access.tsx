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
import {
  AppWindow,
  BookOpen,
  FileText,
  KeyRound,
  RadioTower,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'

import { ArcoCard } from '@/components/arco'
import { cn } from '@/lib/utils'

type QuickPath =
  | '/keys'
  | '/channels'
  | '/usage-logs'
  | '/pricing'
  | '/playground'
  | '/wallet'
  | '/users'

interface QuickLink {
  to: QuickPath
  labelKey: string
  descriptionKey: string
  icon: LucideIcon
  tileClassName: string
  adminOnly?: boolean
}

const QUICK_LINKS: QuickLink[] = [
  {
    to: '/keys',
    labelKey: 'API Keys',
    descriptionKey: 'Create and rotate access keys',
    icon: KeyRound,
    tileClassName: 'bg-primary/10 text-primary',
  },
  {
    to: '/playground',
    labelKey: 'Playground',
    descriptionKey: 'Test a model before shipping',
    icon: AppWindow,
    tileClassName: 'bg-success/10 text-success',
  },
  {
    to: '/usage-logs',
    labelKey: 'Usage Logs',
    descriptionKey: 'Inspect requests and billing',
    icon: FileText,
    tileClassName: 'bg-chart-3/10 text-chart-3',
  },
  {
    to: '/pricing',
    labelKey: 'Pricing',
    descriptionKey: 'Compare model rates',
    icon: BookOpen,
    tileClassName: 'bg-chart-4/10 text-chart-4',
  },
  {
    to: '/wallet',
    labelKey: 'Wallet',
    descriptionKey: 'Top up and review invoices',
    icon: Wallet,
    tileClassName: 'bg-warning/10 text-warning',
  },
  {
    to: '/channels',
    labelKey: 'Channels',
    descriptionKey: 'Configure upstream providers',
    icon: RadioTower,
    tileClassName: 'bg-chart-2/10 text-chart-2',
    adminOnly: true,
  },
  {
    to: '/users',
    labelKey: 'Users',
    descriptionKey: 'Manage accounts and quotas',
    icon: Users,
    tileClassName: 'bg-destructive/10 text-destructive',
    adminOnly: true,
  },
]

interface QuickAccessProps {
  isAdmin: boolean
}

/** Arco "quick entry" strip: icon tiles that jump straight to a tool. */
export function QuickAccess(props: QuickAccessProps) {
  const { t } = useTranslation()
  const links = useMemo(
    () => QUICK_LINKS.filter((link) => !link.adminOnly || props.isAdmin),
    [props.isAdmin]
  )

  return (
    <ArcoCard
      title={t('Quick access')}
      description={t('Jump straight to the tools you use most')}
      bodyClassName='p-3'
    >
      <nav
        aria-label={t('Quick access')}
        className='grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4'
      >
        {links.map((link) => {
          const Icon = link.icon

          return (
            <Link
              key={link.to}
              to={link.to}
              className='group border-border/70 hover:border-primary/40 hover:bg-primary/[0.03] focus-visible:ring-ring/60 flex min-w-0 items-center gap-2.5 rounded-md border px-3 py-2.5 transition-colors outline-none focus-visible:ring-2'
            >
              <span
                className={cn(
                  'flex size-9 shrink-0 items-center justify-center rounded-md',
                  link.tileClassName
                )}
                aria-hidden='true'
              >
                <Icon className='size-4' />
              </span>
              <span className='flex min-w-0 flex-col'>
                <span className='text-foreground group-hover:text-primary truncate text-sm font-medium transition-colors'>
                  {t(link.labelKey)}
                </span>
                <span className='text-muted-foreground truncate text-xs'>
                  {t(link.descriptionKey)}
                </span>
              </span>
            </Link>
          )
        })}
      </nav>
    </ArcoCard>
  )
}
