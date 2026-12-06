import { ArrowDown, ArrowUp } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import type {
  SubscriptionMarketingDisplayConfig,
  SubscriptionMarketingModule,
} from '@/features/service-catalog/types'

import { SettingsPageFormActions } from '../components/settings-page-context'
import { SettingsSection } from '../components/settings-section'
import { useUpdateOption } from '../hooks/use-update-option'

const MODULES: SubscriptionMarketingModule[] = ['savings', 'highlights']

function parseConfig(raw: string): SubscriptionMarketingDisplayConfig {
  try {
    const parsed = JSON.parse(
      raw
    ) as Partial<SubscriptionMarketingDisplayConfig>
    const modules = Array.isArray(parsed.modules)
      ? [
          ...new Set(
            parsed.modules.filter(
              (module): module is SubscriptionMarketingModule =>
                MODULES.includes(module as SubscriptionMarketingModule)
            )
          ),
        ]
      : MODULES
    return { enabled: parsed.enabled !== false, modules }
  } catch {
    return { enabled: true, modules: MODULES }
  }
}

export function SubscriptionMarketingSettingsSection({
  value,
}: {
  value: string
}) {
  const { t } = useTranslation()
  const updateOption = useUpdateOption()
  const [config, setConfig] = useState(() => parseConfig(value))
  const [savedValue, setSavedValue] = useState(() =>
    JSON.stringify(parseConfig(value))
  )
  const currentValue = JSON.stringify(config)
  const isDirty = currentValue !== savedValue

  const save = async () => {
    await updateOption.mutateAsync({
      key: 'subscription.marketing_display',
      value: currentValue,
    })
    setSavedValue(currentValue)
  }

  const toggleModule = (
    module: SubscriptionMarketingModule,
    enabled: boolean
  ) => {
    const modules = config.modules.filter((item) => item !== module)
    if (enabled) modules.push(module)
    setConfig({ ...config, modules })
  }

  const moveModule = (index: number, direction: -1 | 1) => {
    const nextIndex = index + direction
    if (nextIndex < 0 || nextIndex >= config.modules.length) return
    const modules = [...config.modules]
    const module = modules[index]
    modules[index] = modules[nextIndex]
    modules[nextIndex] = module
    setConfig({ ...config, modules })
  }

  return (
    <SettingsSection title={t('Subscription marketing display')}>
      <div className='space-y-5'>
        <div className='flex items-center justify-between gap-4 rounded-lg border p-4'>
          <div className='space-y-1'>
            <Label htmlFor='subscription-marketing-enabled'>
              {t('Enable marketing display')}
            </Label>
            <p className='text-muted-foreground text-sm'>
              {t(
                'Turn off all marketing modules while keeping popular plan badges.'
              )}
            </p>
          </div>
          <Switch
            id='subscription-marketing-enabled'
            checked={config.enabled}
            onCheckedChange={(enabled) => setConfig({ ...config, enabled })}
          />
        </div>
        <div className='space-y-3'>
          <h3 className='text-sm font-medium'>
            {t('Marketing modules and order')}
          </h3>
          {MODULES.map((module) => {
            const index = config.modules.indexOf(module)
            const checked = index >= 0
            const label =
              module === 'savings'
                ? t('Pay-as-you-go savings')
                : t('Plan highlights')
            return (
              <div
                key={module}
                className='flex items-center justify-between gap-3 rounded-lg border p-3'
              >
                <div className='flex min-w-0 items-center gap-3'>
                  <Switch
                    id={`subscription-marketing-${module}`}
                    checked={checked}
                    onCheckedChange={(enabled) => toggleModule(module, enabled)}
                  />
                  <Label htmlFor={`subscription-marketing-${module}`}>
                    {label}
                  </Label>
                </div>
                {checked && (
                  <div className='flex shrink-0 items-center gap-1'>
                    <span className='text-muted-foreground mr-2 text-xs'>
                      {t('Position {{position}}', { position: index + 1 })}
                    </span>
                    <Button
                      type='button'
                      variant='outline'
                      size='icon-sm'
                      aria-label={t('Move {{module}} up', { module: label })}
                      disabled={index === 0}
                      onClick={() => moveModule(index, -1)}
                    >
                      <ArrowUp />
                    </Button>
                    <Button
                      type='button'
                      variant='outline'
                      size='icon-sm'
                      aria-label={t('Move {{module}} down', { module: label })}
                      disabled={index === config.modules.length - 1}
                      onClick={() => moveModule(index, 1)}
                    >
                      <ArrowDown />
                    </Button>
                  </div>
                )}
              </div>
            )
          })}
        </div>
        <SettingsPageFormActions
          onSave={() => void save()}
          isSaving={updateOption.isPending}
          isSaveDisabled={!isDirty}
        />
      </div>
    </SettingsSection>
  )
}
