import { useTranslation } from 'react-i18next'

import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'

import {
  defaultServiceDisplayConfig,
  parseServiceDisplayConfig,
} from '../lib/display-config'
import type {
  ServiceDisplayConfig,
  ServiceDisplaySample,
  ServiceKind,
} from '../types'
import { ServiceDisplayCard } from './service-display-card'
import {
  ServiceDisplayBlockOrder,
  ServiceDisplayFieldOrder,
} from './service-display-order-controls'

interface Props {
  kind: ServiceKind
  value: string | undefined
  onChange: (value: string) => void
  sample: ServiceDisplaySample
}

export function ServiceDisplayEditor(props: Props) {
  const { t } = useTranslation()
  const config = parseServiceDisplayConfig(props.value, props.kind)

  const updateConfig = (changes: Partial<ServiceDisplayConfig>) => {
    const next = { ...config, ...changes }
    props.onChange(JSON.stringify(next))
  }

  const updateFields = (fields: string[]) => {
    updateConfig({
      fields,
      blocks: config.blocks.filter(
        (block) => block.type !== 'field' || fields.includes(block.field || '')
      ),
    })
  }

  const modeItems = [
    { value: 'preset', label: t('Preset card') },
    { value: 'preset_custom', label: t('Preset with custom content') },
    { value: 'custom_template', label: t('Custom layout') },
  ]
  const styleItems = [
    { value: 'standard', label: t('Standard card') },
    { value: 'compact', label: t('Compact card') },
    { value: 'recommended', label: t('Recommended card') },
  ]
  const themeItems = [
    { value: 'default', label: t('Default theme') },
    { value: 'green', label: t('Green theme') },
    { value: 'coral', label: t('Coral theme') },
  ]
  const previewConfig =
    config.mode === 'preset'
      ? {
          ...defaultServiceDisplayConfig(props.kind),
          style: config.style,
          theme: config.theme,
          popular: config.popular,
          usage_reference_price: config.usage_reference_price,
        }
      : config

  return (
    <div className='space-y-4'>
      <div className='grid grid-cols-1 gap-3 sm:grid-cols-3'>
        <div className='space-y-1'>
          <Label htmlFor='display-mode'>{t('Display mode')}</Label>
          <Select
            items={modeItems}
            value={config.mode}
            onValueChange={(value) =>
              updateConfig({
                mode: (value || 'preset') as ServiceDisplayConfig['mode'],
              })
            }
          >
            <SelectTrigger id='display-mode' className='w-full'>
              <SelectValue />
            </SelectTrigger>
            <SelectContent alignItemWithTrigger={false}>
              <SelectGroup>
                {modeItems.map((item) => (
                  <SelectItem key={item.value} value={item.value}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </div>
        <div className='space-y-1'>
          <Label htmlFor='display-style'>{t('Card style')}</Label>
          <Select
            items={styleItems}
            value={config.style}
            onValueChange={(value) =>
              updateConfig({
                style: (value || 'standard') as ServiceDisplayConfig['style'],
              })
            }
          >
            <SelectTrigger id='display-style' className='w-full'>
              <SelectValue />
            </SelectTrigger>
            <SelectContent alignItemWithTrigger={false}>
              <SelectGroup>
                {styleItems.map((item) => (
                  <SelectItem key={item.value} value={item.value}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </div>
        <div className='space-y-1'>
          <Label htmlFor='display-theme'>{t('Theme')}</Label>
          <Select
            items={themeItems}
            value={config.theme}
            onValueChange={(value) =>
              updateConfig({
                theme: (value || 'default') as ServiceDisplayConfig['theme'],
              })
            }
          >
            <SelectTrigger id='display-theme' className='w-full'>
              <SelectValue />
            </SelectTrigger>
            <SelectContent alignItemWithTrigger={false}>
              <SelectGroup>
                {themeItems.map((item) => (
                  <SelectItem key={item.value} value={item.value}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className='grid grid-cols-1 gap-3 sm:grid-cols-2'>
        <div className='flex items-center justify-between gap-3 rounded-md border p-3'>
          <Label htmlFor='display-popular'>{t('Mark as most popular')}</Label>
          <Switch
            id='display-popular'
            checked={config.popular}
            onCheckedChange={(popular) => updateConfig({ popular })}
          />
        </div>
        <div className='space-y-1'>
          <Label htmlFor='usage-reference-price'>
            {props.kind === 'team'
              ? t('Pay-as-you-go reference price per seat per month')
              : t('Pay-as-you-go reference price for this plan period')}
          </Label>
          <Input
            id='usage-reference-price'
            type='number'
            min='0'
            step='0.01'
            value={config.usage_reference_price || ''}
            onChange={(event) =>
              updateConfig({
                usage_reference_price: Math.max(
                  0,
                  Number(event.target.value) || 0
                ),
              })
            }
          />
        </div>
      </div>

      {config.mode !== 'preset' && (
        <>
          <div className='space-y-1'>
            <Label htmlFor='display-description'>{t('Description')}</Label>
            <Textarea
              id='display-description'
              maxLength={500}
              rows={2}
              value={config.description}
              onChange={(event) =>
                updateConfig({ description: event.target.value })
              }
            />
          </div>
          <div className='space-y-1'>
            <Label htmlFor='display-badge'>{t('Badge')}</Label>
            <Input
              id='display-badge'
              maxLength={32}
              value={config.badge}
              onChange={(event) => updateConfig({ badge: event.target.value })}
            />
          </div>
          <div className='space-y-1'>
            <Label htmlFor='display-highlights'>{t('Highlights')}</Label>
            <Textarea
              id='display-highlights'
              rows={3}
              value={config.highlights.join('\n')}
              onChange={(event) =>
                updateConfig({
                  highlights: event.target.value
                    .split('\n')
                    .map((line) => line.trim())
                    .filter(Boolean)
                    .slice(0, 8),
                })
              }
            />
          </div>
        </>
      )}

      {config.mode !== 'preset' && (
        <ServiceDisplayFieldOrder
          kind={props.kind}
          fields={config.fields}
          onChange={updateFields}
        />
      )}

      {config.mode === 'custom_template' && (
        <ServiceDisplayBlockOrder
          config={config}
          onChange={(blocks) => updateConfig({ blocks })}
        />
      )}

      <div className='space-y-2 border-t pt-3'>
        <h4 className='text-sm font-medium'>{t('Preview')}</h4>
        <ServiceDisplayCard
          {...props.sample}
          config={previewConfig}
          marketingDisplay={{
            enabled: true,
            modules: ['savings', 'highlights'],
          }}
          purchaseLabel={t('Subscribe Now')}
          preview
        />
      </div>
    </div>
  )
}
