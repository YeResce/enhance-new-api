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
import { zodResolver } from '@hookform/resolvers/zod'
import type { Resolver } from 'react-hook-form'
import { useTranslation } from 'react-i18next'

import { Alert, AlertDescription } from '@/components/ui/alert'
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'

import { FormDirtyIndicator } from '../components/form-dirty-indicator'
import { FormNavigationGuard } from '../components/form-navigation-guard'
import {
  SettingsForm,
  SettingsFormGrid,
  SettingsSwitchItem,
  SettingsSwitchContent,
} from '../components/settings-form-layout'
import { SettingsPageFormActions } from '../components/settings-page-context'
import { SettingsSection } from '../components/settings-section'
import { useSettingsForm } from '../hooks/use-settings-form'
import { useUpdateOption } from '../hooks/use-update-option'
import {
  registrationAbuseSchema,
  type RegistrationAbuseValues,
  type RegistrationAbuseOptions,
} from './registration-abuse-schema'

export function RegistrationAbuseSection(props: {
  defaultValues: RegistrationAbuseOptions
}) {
  const { t } = useTranslation()
  const update = useUpdateOption()
  const values = Object.fromEntries(
    Object.entries(props.defaultValues)
      .filter(([key]) => key.startsWith('registration_abuse_setting.'))
      .map(([key, value]) => [
        key.slice('registration_abuse_setting.'.length),
        value,
      ])
  ) as RegistrationAbuseValues
  const { form, handleSubmit, isDirty, isSubmitting } =
    useSettingsForm<RegistrationAbuseValues>({
      defaultValues: values,
      resolver: zodResolver(
        registrationAbuseSchema
      ) as Resolver<RegistrationAbuseValues>,
      onSubmit: async (_data, changed) => {
        for (const [key, value] of Object.entries(changed)) {
          await update.mutateAsync({
            key: `registration_abuse_setting.${key}`,
            value: value as string | number | boolean,
          })
        }
      },
    })
  const switches = [
    ['enabled', t('Registration protection')],
    ['rate_limit_enabled', t('Registration rate limits')],
    ['honeypot_enabled', t('Registration honeypot')],
    ['disposable_email_enabled', t('Block disposable email addresses')],
    [
      'normalize_email_aliases',
      t('Normalize email aliases for invitation eligibility'),
    ],
    ['risk_enabled', t('Registration risk scoring')],
    ['blacklist_enabled', t('Registration blacklist')],
    ['alert_enabled', t('Registration abuse alerts')],
  ] as const
  const numbers = [
    ['ip_hourly', t('Requests per IP per hour')],
    ['ip_daily', t('Requests per IP per day')],
    ['subnet_hourly', t('Requests per subnet per hour')],
    ['device_daily', t('Requests per device per day')],
    ['domain_hourly', t('Requests per email domain per hour')],
    ['medium_threshold', t('Medium risk threshold')],
    ['high_threshold', t('High risk threshold')],
    [
      'minimum_verification_seconds',
      t('Minimum verification interval (seconds)'),
    ],
    ['subnet_risk_count', t('Subnet registration risk threshold')],
    ['candidate_hits', t('Honeypot hits before blacklist review')],
    ['alert_threshold', t('Registration alert threshold')],
    ['alert_window_minutes', t('Alert window (minutes)')],
    ['retention_days', t('Registration audit retention (days)')],
  ] as const
  return (
    <SettingsSection title={t('Registration protection')}>
      <FormNavigationGuard when={isDirty} />
      <Alert>
        <AlertDescription>
          {t(
            'Configure trusted proxies before using IP limits. Medium risk requires a configured Turnstile site key and secret; high risk accounts cannot earn invitation rewards.'
          )}
        </AlertDescription>
      </Alert>
      <Form {...form}>
        <SettingsForm onSubmit={handleSubmit}>
          <SettingsPageFormActions
            onSave={handleSubmit}
            isSaving={isSubmitting}
          />
          <FormDirtyIndicator isDirty={isDirty} />
          <SettingsFormGrid>
            {switches.map(([name, label]) => (
              <FormField
                key={name}
                control={form.control}
                name={name}
                render={({ field }) => (
                  <SettingsSwitchItem>
                    <SettingsSwitchContent>
                      <FormLabel>{label}</FormLabel>
                    </SettingsSwitchContent>
                    <FormControl>
                      <Switch
                        checked={field.value}
                        onCheckedChange={field.onChange}
                        disabled={isSubmitting}
                      />
                    </FormControl>
                    <FormMessage />
                  </SettingsSwitchItem>
                )}
              />
            ))}
            {numbers.map(([name, label]) => (
              <FormField
                key={name}
                control={form.control}
                name={name}
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{label}</FormLabel>
                    <FormControl>
                      <Input
                        type='number'
                        min={name === 'minimum_verification_seconds' ? 0 : 1}
                        step={1}
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            ))}
            <FormField
              control={form.control}
              name='honeypot_mode'
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('Honeypot response')}</FormLabel>
                  <Select value={field.value} onValueChange={field.onChange}>
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value='reject'>
                        {t('Reject request')}
                      </SelectItem>
                      <SelectItem value='score'>
                        {t('Disable invitation eligibility')}
                      </SelectItem>
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name='disposable_domains'
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('Disposable email domains')}</FormLabel>
                  <FormControl>
                    <Textarea rows={5} {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </SettingsFormGrid>
        </SettingsForm>
      </Form>
    </SettingsSection>
  )
}
