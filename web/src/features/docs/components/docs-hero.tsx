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
import { BookOpen, CreditCard, KeyRound, LayoutDashboard } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'

export function DocsHero() {
  const { t } = useTranslation()

  const links = [
    { label: t('API keys'), to: '/keys' as const, icon: KeyRound },
    { label: t('Models & pricing'), to: '/pricing' as const, icon: BookOpen },
    {
      label: t('Subscription services'),
      to: '/team-plans' as const,
      icon: CreditCard,
    },
    {
      label: t('Console'),
      to: '/dashboard' as const,
      icon: LayoutDashboard,
    },
  ]

  return (
    <div className='border-border bg-card/40 relative overflow-hidden rounded-2xl border p-6 md:p-10'>
      <div
        aria-hidden='true'
        className='pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(ellipse_60%_60%_at_20%_0%,var(--primary)_0%,transparent_60%)] opacity-[0.08]'
      />
      <h1 className='text-3xl font-bold tracking-tight md:text-4xl'>
        {t('Documentation')}
      </h1>
      <p className='text-muted-foreground mt-3 max-w-2xl text-sm leading-relaxed md:text-base'>
        {t(
          'Everything you need to connect your models, understand billing, and integrate with the API.'
        )}
      </p>
      <div className='mt-5 flex flex-wrap gap-2'>
        {links.map((link) => {
          const Icon = link.icon
          return (
            <Button
              key={link.to}
              variant='outline'
              size='sm'
              render={<Link to={link.to} />}
            >
              <Icon aria-hidden='true' className='size-4' />
              {link.label}
            </Button>
          )
        })}
      </div>
    </div>
  )
}
