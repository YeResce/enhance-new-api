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
import { Link, useNavigate } from '@tanstack/react-router'
import { ChevronDown } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { ArcoCard } from '@/components/arco'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useMediaQuery } from '@/hooks/use-media-query'
import { cn } from '@/lib/utils'

import {
  TEAM_NAVIGATION,
  TEAM_SECTION_LABELS,
  type TeamSectionId,
} from '../section-registry'

export function TeamNavigation(props: {
  section: TeamSectionId
  canManageMembers: boolean
}) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const narrow = useMediaQuery('(width < 64rem)')
  const groups = TEAM_NAVIGATION.map(({ label, sections }) => ({
    label,
    sections: sections.filter(
      (id) => id !== 'requests' || props.canManageMembers
    ),
  }))

  if (narrow) {
    const currentLabel = t(TEAM_SECTION_LABELS[props.section])
    return (
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant='outline'
              className='h-auto min-h-10 w-full justify-between py-2 text-start whitespace-normal'
            />
          }
        >
          <span className='min-w-0 [overflow-wrap:anywhere]'>
            <span className='text-muted-foreground me-2 text-xs'>
              {t('Current page')}
            </span>{' '}
            {currentLabel}
          </span>
          <ChevronDown aria-hidden='true' />
        </DropdownMenuTrigger>
        <DropdownMenuContent
          className='max-w-[calc(100vw-1.5rem)]'
          aria-label={t('Team navigation')}
        >
          {groups.map((group) => (
            <DropdownMenuGroup key={group.label}>
              <DropdownMenuLabel>{t(group.label)}</DropdownMenuLabel>
              {group.sections.map((id) => (
                <DropdownMenuItem
                  key={id}
                  aria-current={props.section === id ? 'page' : undefined}
                  className={cn(
                    'min-h-9 [overflow-wrap:anywhere]',
                    props.section === id &&
                      'bg-primary/10 font-medium text-primary'
                  )}
                  onClick={() =>
                    void navigate({
                      to: '/team/$section',
                      params: { section: id },
                    })
                  }
                >
                  {t(TEAM_SECTION_LABELS[id])}
                </DropdownMenuItem>
              ))}
            </DropdownMenuGroup>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    )
  }

  return (
    <ArcoCard size='sm'>
      <nav aria-label={t('Team navigation')} className='space-y-3'>
        {groups.map((group) => (
          <div key={group.label}>
            <p className='text-muted-foreground px-2 py-1 text-xs font-medium'>
              {t(group.label)}
            </p>
            <ul className='space-y-0.5'>
              {group.sections.map((id) => (
                <li key={id}>
                  <Link
                    to='/team/$section'
                    params={{ section: id }}
                    activeOptions={{ exact: true, includeSearch: false }}
                    className='hover:bg-accent aria-[current=page]:bg-primary/10 aria-[current=page]:text-primary block rounded-sm px-2 py-1.5 text-sm [overflow-wrap:anywhere] aria-[current=page]:font-semibold'
                  >
                    {t(TEAM_SECTION_LABELS[id])}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>
    </ArcoCard>
  )
}
