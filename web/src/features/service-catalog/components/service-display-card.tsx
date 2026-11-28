import { Check, Sparkles } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { StatusBadge } from '@/components/status-badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Separator } from '@/components/ui/separator'

import type {
  ServiceDisplayBlock,
  ServiceDisplayConfig,
  ServiceDisplayField,
} from '../types'

interface Props {
  title: string
  subtitle: string
  price: string
  terms: string
  config: ServiceDisplayConfig
  fields: ServiceDisplayField[]
  purchaseLabel: string
  onPurchase?: () => void
  purchaseDisabled?: boolean
  preview?: boolean
}

export function ServiceDisplayCard(props: Props) {
  const { t } = useTranslation()
  const fieldMap = new Map(props.fields.map((field) => [field.key, field]))
  const isCompact = props.config.style === 'compact'
  const themeClass = {
    default: 'border-border',
    green: 'border-emerald-300 dark:border-emerald-800',
    coral: 'border-rose-300 dark:border-rose-800',
  }[props.config.theme]
  const priceClass = {
    default: 'text-primary',
    green: 'text-emerald-700 dark:text-emerald-300',
    coral: 'text-rose-700 dark:text-rose-300',
  }[props.config.theme]

  const renderField = (key: string, renderKey = key) => {
    const field = fieldMap.get(key)
    if (!field) return null
    return (
      <div
        key={renderKey}
        className='text-muted-foreground flex items-start justify-between gap-3 text-xs'
      >
        <span>{field.label}</span>
        <span className='text-foreground text-right'>{field.value}</span>
      </div>
    )
  }

  const renderBlock = (block: ServiceDisplayBlock) => {
    const key = block.field ? `${block.type}-${block.field}` : block.type
    switch (block.type) {
      case 'title':
        return (
          <h2 key={key} className='font-semibold'>
            {props.title}
          </h2>
        )
      case 'description': {
        const description = props.config.description || props.subtitle
        return description ? (
          <p key={key} className='text-muted-foreground text-sm'>
            {description}
          </p>
        ) : null
      }
      case 'badge': {
        const badge = props.config.badge
        if (!badge && props.config.style !== 'recommended') return null
        return (
          <StatusBadge
            key={key}
            variant='info'
            copyable={false}
            className='w-fit'
          >
            {props.config.style === 'recommended' && !badge && (
              <Sparkles className='size-3' />
            )}
            {badge || t('Recommended')}
          </StatusBadge>
        )
      }
      case 'highlights':
        return props.config.highlights.length > 0 ? (
          <ul
            key={key}
            className='space-y-1.5'
            aria-label={t('Service highlights')}
          >
            {props.config.highlights.map((highlight) => (
              <li
                key={highlight}
                className='text-muted-foreground flex items-start gap-2 text-xs'
              >
                <Check className='text-primary mt-0.5 size-3 shrink-0' />
                <span>{highlight}</span>
              </li>
            ))}
          </ul>
        ) : null
      case 'fields':
        return (
          <div
            key={key}
            className='space-y-1.5'
            aria-label={t('Service details')}
          >
            {props.config.fields.map((field) => renderField(field))}
          </div>
        )
      case 'field':
        return renderField(block.field || '', key)
      default:
        return null
    }
  }

  const presetBlocks: ServiceDisplayBlock[] = [
    { type: 'title' },
    { type: 'description' },
    { type: 'badge' },
    { type: 'highlights' },
    { type: 'fields' },
  ]
  const contentBlocks =
    props.config.mode === 'custom_template' ? props.config.blocks : presetBlocks

  return (
    <Card
      data-service-style={props.config.style}
      className={`${themeClass} ${
        props.config.style === 'recommended'
          ? 'ring-primary/15 shadow-sm ring-1'
          : ''
      }`}
    >
      <CardContent
        className={`flex h-full flex-col ${
          isCompact ? 'gap-2.5 p-3' : 'gap-3.5 p-4'
        }`}
      >
        <div className='min-w-0 space-y-2'>
          {contentBlocks.map((block) => renderBlock(block))}
        </div>

        <div className='mt-auto'>
          <Separator className='mb-3' />
          <div className='flex items-end justify-between gap-3'>
            <div className='min-w-0'>
              <p className={`${priceClass} text-xl font-bold`}>{props.price}</p>
              <p className='text-muted-foreground text-xs'>{props.terms}</p>
            </div>
            {!props.preview && (
              <Button
                className='shrink-0'
                variant='outline'
                disabled={props.purchaseDisabled}
                onClick={props.onPurchase}
              >
                {props.purchaseLabel}
              </Button>
            )}
          </div>
          {props.preview && (
            <Button className='mt-3 w-full' variant='outline' disabled>
              {props.purchaseLabel}
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
