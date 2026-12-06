import { Check, Sparkles } from 'lucide-react'
import { Fragment } from 'react'
import { useTranslation } from 'react-i18next'

import { StatusBadge } from '@/components/status-badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { toIntlLocale } from '@/i18n/languages'
import { formatBillingCurrencyFromUSD } from '@/lib/currency'
import { formatNumber } from '@/lib/format'

import type {
  ServiceDisplayBlock,
  ServiceDisplayConfig,
  ServiceDisplayField,
  SubscriptionMarketingDisplayConfig,
  SubscriptionMarketingModule,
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
  marketingDisplay?: SubscriptionMarketingDisplayConfig
  priceAmount?: number
  unlimited?: boolean
}

export function ServiceDisplayCard(props: Props) {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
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
  const marketingDisplay = props.marketingDisplay ?? {
    enabled: true,
    modules: ['savings', 'highlights'] as SubscriptionMarketingModule[],
  }
  const modules = marketingDisplay.enabled ? marketingDisplay.modules : []
  const referencePrice = props.config.usage_reference_price
  const priceAmount = props.priceAmount ?? 0
  const savings =
    !props.unlimited && referencePrice > priceAmount && priceAmount >= 0
      ? referencePrice - (props.priceAmount ?? 0)
      : 0
  const visibleModules = modules.filter((module) => {
    if (module === 'savings') return savings > 0
    return props.config.highlights.length > 0
  })

  const renderMarketingModule = (module: SubscriptionMarketingModule) => {
    if (module === 'savings' && savings > 0) {
      const percentage = (savings / referencePrice) * 100
      return (
        <div
          key={module}
          className='rounded-xl border border-emerald-700/15 bg-emerald-700/[0.04] px-3.5 py-3 text-sm font-medium text-emerald-800 dark:text-emerald-300'
        >
          {t('Save {{amount}} ({{percent}}%) vs. pay-as-you-go', {
            amount: formatBillingCurrencyFromUSD(savings, { locale }),
            percent: formatNumber(percentage, locale),
          })}
        </div>
      )
    }
    if (module === 'highlights' && props.config.highlights.length > 0) {
      return (
        <ul
          key={module}
          className='space-y-3'
          aria-label={t('Service highlights')}
        >
          {props.config.highlights.map((highlight) => (
            <li
              key={highlight}
              className='flex items-start gap-3 text-sm leading-relaxed'
            >
              <Check
                className='text-primary mt-0.5 size-4 shrink-0'
                aria-hidden='true'
              />
              <span>{highlight}</span>
            </li>
          ))}
        </ul>
      )
    }
    return null
  }

  const renderField = (key: string, renderKey = key) => {
    const field = fieldMap.get(key)
    if (!field) return null
    return (
      <div
        key={renderKey}
        className='flex items-start gap-3 text-sm leading-relaxed'
      >
        <Check
          className='text-primary mt-0.5 size-4 shrink-0'
          aria-hidden='true'
        />
        <span className='min-w-0 flex-1'>
          {field.label}
          <span className='text-foreground ml-1 font-medium'>
            {field.value}
          </span>
        </span>
      </div>
    )
  }

  const renderBlock = (block: ServiceDisplayBlock) => {
    const key = block.field ? `${block.type}-${block.field}` : block.type
    switch (block.type) {
      case 'title':
        return (
          <h2 key={key} className='text-2xl font-semibold tracking-tight'>
            {props.title}
          </h2>
        )
      case 'description': {
        const description = props.config.description || props.subtitle
        return description ? (
          <p
            key={key}
            className='text-muted-foreground min-h-10 text-sm leading-relaxed'
          >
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
        return null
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
  const displayBlocks = contentBlocks.filter(
    (block) => block.type !== 'highlights'
  )
  const pricePosition = displayBlocks.reduce((position, block, index) => {
    if (
      block.type === 'title' ||
      block.type === 'description' ||
      block.type === 'badge'
    ) {
      return index
    }
    return position
  }, -1)
  const priceBlock = (
    <div className='border-y py-5'>
      <p
        className={`${priceClass} text-4xl font-bold tracking-tight sm:text-5xl`}
      >
        {props.price}
      </p>
      <p className='text-muted-foreground mt-2 text-sm'>{props.terms}</p>
    </div>
  )

  const card = (
    <Card
      data-service-style={props.config.style}
      className={`bg-card relative h-full min-h-[520px] overflow-visible rounded-3xl ${themeClass} ${
        props.config.style === 'recommended'
          ? 'ring-primary/20 shadow-lg ring-1'
          : ''
      } ${props.config.popular ? 'border-primary ring-primary/10 border-2 shadow-xl ring-4' : 'shadow-sm'}`}
    >
      {props.config.popular && (
        <div className='bg-primary text-primary-foreground absolute -top-3 left-1/2 z-10 -translate-x-1/2 rounded-full px-4 py-1 text-xs font-semibold shadow-sm'>
          {t('Most Popular')}
        </div>
      )}
      <CardContent
        className={`flex h-full min-h-[520px] flex-col ${isCompact ? 'gap-5 p-5 sm:p-6' : 'gap-6 p-6 sm:p-7'} ${props.config.popular ? 'pt-8' : ''}`}
      >
        <div className='min-w-0 space-y-3'>
          {displayBlocks.map((block, index) => (
            <Fragment
              key={block.field ? `${block.type}-${block.field}` : block.type}
            >
              {renderBlock(block)}
              {index === pricePosition && priceBlock}
            </Fragment>
          ))}
        </div>
        {pricePosition === -1 && priceBlock}

        {visibleModules.length > 0 && (
          <div className='space-y-3'>
            {visibleModules.map((module) => renderMarketingModule(module))}
          </div>
        )}

        <div className='mt-auto pt-2'>
          {props.preview ? (
            <Button
              className='h-12 w-full rounded-full text-base font-semibold'
              disabled
            >
              {props.purchaseLabel}
            </Button>
          ) : (
            <Button
              className='h-12 w-full rounded-full text-base font-semibold'
              disabled={props.purchaseDisabled}
              onClick={props.onPurchase}
            >
              {props.purchaseLabel}
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  )

  return card
}
