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
  CircleCheck,
  Copy,
  KeyRound,
  ListChecks,
  TerminalSquare,
  type LucideIcon,
} from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { ArcoCard } from '@/components/arco'
import { Button } from '@/components/ui/button'
import { IconBadge, type IconBadgeTone } from '@/components/ui/icon-badge'
import { fetchTokenKey } from '@/features/keys/api'
import { useCopyToClipboard } from '@/hooks/use-copy-to-clipboard'
import { handleServerError } from '@/lib/handle-server-error'
import { cn } from '@/lib/utils'

import { buildCurlCommand } from '../../lib/setup-guide'

export type SetupActionPath =
  | '/keys'
  | '/channels'
  | '/usage-logs'
  | '/wallet'
  | '/playground'
  | '/pricing'

export interface SetupStep {
  title: string
  description: string
  to: SetupActionPath
  icon: LucideIcon
  completed: boolean
}

export interface SetupQuickAction {
  title: string
  to: SetupActionPath
  icon: LucideIcon
}

export interface SetupRequestExample {
  endpoint: string
  model: string
  keyName: string
  keyId?: number
  displayKey: string
  ready: boolean
}

export interface SetupSignal {
  label: string
  value: string
  icon: LucideIcon
  tone: IconBadgeTone
}

function StepRow(props: {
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

function RequestPreview(props: { example: SetupRequestExample }) {
  const { t } = useTranslation()
  const [isCopying, setIsCopying] = useState(false)
  const { copyToClipboard } = useCopyToClipboard({ notify: false })
  const previewCurl = buildCurlCommand({
    endpoint: props.example.endpoint,
    apiKey: props.example.displayKey,
    model: props.example.model,
  })

  const handleCopyRequest = async () => {
    if (!props.example.keyId || isCopying) return

    setIsCopying(true)
    try {
      const result = await fetchTokenKey(props.example.keyId)
      const key = result.success && result.data?.key ? result.data.key : ''
      if (!key) {
        handleServerError(result, t('Failed to copy to clipboard'))
        return
      }

      const copied = await copyToClipboard(
        buildCurlCommand({
          endpoint: props.example.endpoint,
          apiKey: `sk-${key}`,
          model: props.example.model,
        })
      )
      if (copied) {
        toast.success(t('Copied to clipboard'))
      } else {
        toast.error(t('Failed to copy to clipboard'))
      }
    } catch (error) {
      handleServerError(error, t('Failed to copy to clipboard'))
    } finally {
      setIsCopying(false)
    }
  }

  return (
    <div className='flex min-w-0 flex-col gap-2'>
      <div className='flex items-center justify-between gap-2'>
        <span className='flex min-w-0 items-center gap-1.5'>
          <TerminalSquare
            className='text-muted-foreground size-3.5 shrink-0'
            aria-hidden='true'
          />
          <span className='text-foreground truncate text-xs font-semibold'>
            {t('First API request')}
          </span>
        </span>
        {props.example.ready ? (
          <Button
            variant='outline'
            size='xs'
            disabled={isCopying}
            onClick={handleCopyRequest}
            aria-label={t('Copy ready-to-run curl')}
          >
            <Copy data-icon='inline-start' />
            {isCopying ? t('Loading') : t('Copy')}
          </Button>
        ) : (
          <Button
            variant='outline'
            size='xs'
            render={<Link to='/keys' />}
          >
            {t('Create API Key')}
          </Button>
        )}
      </div>

      <div className='bg-muted text-muted-foreground max-h-40 min-w-0 overflow-auto rounded-md border p-2.5 font-mono text-[11px] leading-relaxed'>
        <pre className='whitespace-pre'>{previewCurl}</pre>
      </div>

      <div className='text-muted-foreground truncate text-xs'>
        {props.example.ready
          ? `${props.example.keyName} · ${props.example.model}`
          : t('Create an API key to unlock the real request')}
      </div>
    </div>
  )
}

function SignalList(props: { signals: SetupSignal[] }) {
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
              {signal.value}
            </dd>
          </div>
        )
      })}
    </dl>
  )
}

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
              <StepRow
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
          <RequestPreview example={props.example} />
          <SignalList signals={props.signals} />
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
