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
  ChevronDown,
  ChevronUp,
  KeyRound,
  ListChecks,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { ArcoCard } from '@/components/arco'
import { Button } from '@/components/ui/button'

import { SetupGuideStepRow } from './setup-guide-step-row'
import { SetupRequestPreview } from './setup-guide-request-preview'
import { SetupSignalList } from './setup-guide-signals'
import type {
  SetupQuickAction,
  SetupRequestExample,
  SetupSignal,
  SetupStep,
} from './setup-guide-types'

export type {
  SetupActionPath,
  SetupQuickAction,
  SetupRequestExample,
  SetupSignal,
  SetupStep,
} from './setup-guide-types'

interface SetupGuideCardProps {
  id: string
  steps: SetupStep[]
  example: SetupRequestExample
  signals: SetupSignal[]
  quickActions: SetupQuickAction[]
  onHide: () => void
}

/** Expanded onboarding guide: numbered steps beside a live request preview. */
export function SetupGuideCard(props: SetupGuideCardProps) {
  const { t } = useTranslation()

  return (
    <ArcoCard flush className='overflow-hidden'>
      <div className='grid min-w-0 xl:grid-cols-[minmax(0,1fr)_21rem]'>
        <div className='flex min-w-0 flex-col gap-4 p-4 sm:p-5'>
          <div className='flex flex-wrap items-start justify-between gap-3'>
            <div className='flex min-w-0 flex-col gap-1'>
              <span className='text-muted-foreground flex items-center gap-1.5 text-xs font-medium'>
                <ListChecks className='size-3.5' aria-hidden='true' />
                {t('Get started')}
              </span>
              <h3 className='text-foreground text-lg leading-7 font-semibold'>
                {t('Build on your API gateway in minutes')}
              </h3>
              <p className='text-muted-foreground max-w-xl text-sm leading-relaxed'>
                {t(
                  'A focused home for keys, balance, routing, and service health.'
                )}
              </p>
            </div>
            <div className='flex flex-wrap items-center gap-2'>
              <Button
                variant='outline'
                size='sm'
                aria-expanded={true}
                aria-controls={props.id}
                onClick={props.onHide}
              >
                <ChevronUp data-icon='inline-start' />
                {t('Hide setup guide')}
              </Button>
              <Button size='sm' render={<Link to='/keys' />}>
                <KeyRound data-icon='inline-start' />
                {t('Create API Key')}
              </Button>
            </div>
          </div>

          <ol className='flex flex-col gap-1.5'>
            {props.steps.map((step, index) => (
              <SetupGuideStepRow
                key={step.title}
                step={step}
                index={index}
                isLast={index === props.steps.length - 1}
              />
            ))}
          </ol>

          <div className='border-border/70 flex flex-wrap items-center gap-2 border-t pt-3'>
            <span className='text-muted-foreground text-xs font-medium'>
              {t('Recommended actions')}
            </span>
            {props.quickActions.map((action) => {
              const Icon = action.icon

              return (
                <Button
                  key={action.title}
                  variant='outline'
                  size='xs'
                  render={<Link to={action.to} />}
                >
                  <Icon data-icon='inline-start' />
                  {action.title}
                </Button>
              )
            })}
          </div>
        </div>

        <div className='bg-muted/40 border-border/70 flex min-w-0 flex-col gap-3 border-t p-4 xl:border-t-0 xl:border-l'>
          <SetupRequestPreview example={props.example} />
          <SetupSignalList signals={props.signals} />
        </div>
      </div>
    </ArcoCard>
  )
}

interface SetupGuideStripProps {
  id: string
  completedStepCount: number
  totalStepCount: number
  quickActions: SetupQuickAction[]
  onShow: () => void
}

/** Collapsed onboarding strip shown while setup is still incomplete. */
export function SetupGuideStrip(props: SetupGuideStripProps) {
  const { t } = useTranslation()

  return (
    <ArcoCard flush>
      <div className='flex flex-wrap items-center justify-between gap-3 px-4 py-3'>
        <div className='flex min-w-0 items-center gap-3'>
          <span
            className='bg-primary/10 text-primary flex size-9 shrink-0 items-center justify-center rounded-md'
            aria-hidden='true'
          >
            <ListChecks className='size-4' />
          </span>
          <div className='flex min-w-0 flex-col'>
            <div className='flex items-center gap-2'>
              <h3 className='text-foreground truncate text-sm font-semibold'>
                {t('Setup guide')}
              </h3>
              <span className='bg-muted text-muted-foreground rounded-sm px-1.5 py-0.5 text-xs font-medium'>
                {t('Setup progress: {{completed}}/{{total}}', {
                  completed: props.completedStepCount,
                  total: props.totalStepCount,
                })}
              </span>
            </div>
            <p className='text-muted-foreground truncate text-xs'>
              {t('Setup guide is collapsed. Expand it anytime.')}
            </p>
          </div>
        </div>

        <div className='flex flex-wrap items-center gap-2'>
          {props.quickActions.map((action) => {
            const Icon = action.icon

            return (
              <Button
                key={action.title}
                variant='outline'
                size='xs'
                render={<Link to={action.to} />}
              >
                <Icon data-icon='inline-start' />
                {action.title}
              </Button>
            )
          })}
          <Button
            variant='outline'
            size='xs'
            aria-expanded={false}
            aria-controls={props.id}
            onClick={props.onShow}
          >
            <ChevronDown data-icon='inline-start' />
            {t('Show setup guide')}
          </Button>
        </div>
      </div>
    </ArcoCard>
  )
}
