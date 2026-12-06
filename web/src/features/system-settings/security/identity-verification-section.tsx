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
import { Loader2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import type { Resolver } from 'react-hook-form'
import { useTranslation } from 'react-i18next'

import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form'
import { Input } from '@/components/ui/input'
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
import { handleServerError } from '@/lib/handle-server-error'

import { testIdentityVerificationProvider } from '../api'
import { FormDirtyIndicator } from '../components/form-dirty-indicator'
import { FormNavigationGuard } from '../components/form-navigation-guard'
import {
  SettingsForm,
  SettingsFormGrid,
  SettingsFormGridItem,
  SettingsSwitchContent,
  SettingsSwitchItem,
} from '../components/settings-form-layout'
import { SettingsPageFormActions } from '../components/settings-page-context'
import { SettingsSection } from '../components/settings-section'
import { useSettingsForm } from '../hooks/use-settings-form'
import { useUpdateOption } from '../hooks/use-update-option'
import type { IdentityVerificationTestResult } from '../types'
import {
  IDENTITY_VERIFICATION_ENTERPRISE_PRESETS,
  IDENTITY_VERIFICATION_PRESETS,
} from './identity-verification-presets'
import {
  IDENTITY_VERIFICATION_ACTIONS,
  identityVerificationSchema,
  type IdentityVerificationAction,
  type IdentityVerificationOptions,
  type IdentityVerificationValues,
} from './identity-verification-schema'

const READ_ONLY_KEYS = new Set(['api_key_configured', 'sign_secret_configured'])

export function IdentityVerificationSection(props: {
  defaultValues: IdentityVerificationOptions
}) {
  const { t } = useTranslation()
  const update = useUpdateOption()
  const [testName, setTestName] = useState('')
  const [testIdNumber, setTestIdNumber] = useState('')
  const [testType, setTestType] = useState<'personal' | 'enterprise'>(
    'personal'
  )
  const [testEnterpriseName, setTestEnterpriseName] = useState('')
  const [testCreditCode, setTestCreditCode] = useState('')
  const [testLegalPersonName, setTestLegalPersonName] = useState('')
  const [testLegalPersonIdNumber, setTestLegalPersonIdNumber] = useState('')
  const [testing, setTesting] = useState(false)
  const [presetId, setPresetId] = useState('')
  const [enterprisePresetId, setEnterprisePresetId] = useState('')
  const [testResult, setTestResult] =
    useState<IdentityVerificationTestResult | null>(null)

  const values = useMemo(
    () =>
      Object.fromEntries(
        Object.entries(props.defaultValues)
          .filter(([key]) => key.startsWith('identity_verification_setting.'))
          .map(([key, value]) => [
            key.slice('identity_verification_setting.'.length),
            value,
          ])
      ) as IdentityVerificationValues,
    [props.defaultValues]
  )

  const { form, handleSubmit, isDirty, isSubmitting } =
    useSettingsForm<IdentityVerificationValues>({
      defaultValues: values,
      resolver: zodResolver(
        identityVerificationSchema
      ) as Resolver<IdentityVerificationValues>,
      onSubmit: async (_data, changed) => {
        const entries = Object.entries(changed).filter(
          ([key]) => !READ_ONLY_KEYS.has(key)
        )
        const typeKeys = new Set(['personal_enabled', 'enterprise_enabled'])
        const enabledEntry = entries.find(([key]) => key === 'enabled')
        const configEntries = entries.filter(
          ([key]) => key !== 'enabled' && !typeKeys.has(key)
        )
        const typeEntries = entries.filter(([key]) => typeKeys.has(key))
        // Provider fields are saved before the type is enabled, and the master
        // switch is saved last so its validation sees the complete config.
        const ordered =
          enabledEntry && enabledEntry[1] === false
            ? [enabledEntry, ...configEntries, ...typeEntries]
            : [
                ...configEntries,
                ...typeEntries,
                ...(enabledEntry ? [enabledEntry] : []),
              ]
        for (const [key, value] of ordered) {
          if (
            (key === 'api_key' || key === 'sign_secret') &&
            String(value ?? '').trim() === ''
          ) {
            continue
          }
          await update.mutateAsync({
            key: `identity_verification_setting.${key}`,
            value:
              key === 'restricted_actions'
                ? JSON.stringify(value)
                : (value as string | number | boolean),
          })
        }
      },
    })

  const enterpriseBodyTemplate = form.watch('enterprise_body_template')
  const enterpriseRequiresLegalPerson =
    enterpriseBodyTemplate.includes('{{legal_person_name}}') ||
    enterpriseBodyTemplate.includes('{{legal_person_id_number}}')

  const applyPreset = (id: string) => {
    setPresetId(id)
    const preset = IDENTITY_VERIFICATION_PRESETS.find((item) => item.id === id)
    if (!preset) return
    for (const [key, value] of Object.entries(preset.values)) {
      form.setValue(key as keyof IdentityVerificationValues, value as never, {
        shouldDirty: true,
        shouldTouch: true,
      })
    }
  }

  const applyEnterprisePreset = (id: string) => {
    setEnterprisePresetId(id)
    const preset = IDENTITY_VERIFICATION_ENTERPRISE_PRESETS.find(
      (item) => item.id === id
    )
    if (!preset) return
    for (const [key, value] of Object.entries(preset.values)) {
      form.setValue(key as keyof IdentityVerificationValues, value as never, {
        shouldDirty: true,
        shouldTouch: true,
      })
    }
  }

  const runTest = async () => {
    if (testing) return
    setTesting(true)
    setTestResult(null)
    try {
      const response = await testIdentityVerificationProvider(
        testType === 'enterprise'
          ? {
              verification_type: 'enterprise',
              enterprise_name: testEnterpriseName.trim(),
              credit_code: testCreditCode.trim().toUpperCase(),
              ...(enterpriseRequiresLegalPerson
                ? {
                    legal_person_name: testLegalPersonName.trim(),
                    legal_person_id_number: testLegalPersonIdNumber
                      .trim()
                      .toUpperCase(),
                  }
                : {}),
            }
          : {
              verification_type: 'personal',
              real_name: testName.trim(),
              id_number: testIdNumber.trim().toUpperCase(),
            }
      )
      if (!response.success || !response.data) {
        handleServerError(
          response,
          t('Failed to test the verification interface')
        )
        return
      }
      setTestResult(response.data)
    } catch (error) {
      handleServerError(error, t('Failed to test the verification interface'))
    } finally {
      setTesting(false)
    }
  }

  const actionLabels: Record<
    IdentityVerificationAction,
    { label: string; description: string }
  > = {
    register: {
      label: t('Registration'),
      description: t(
        'Require real-name verification when a new account is created'
      ),
    },
    api_call: {
      label: t('API calls'),
      description: t('Block gateway API calls until the user is verified'),
    },
    token_create: {
      label: t('API key creation'),
      description: t('Block creating API keys until the user is verified'),
    },
    topup: {
      label: t('Top-up and payment'),
      description: t(
        'Block top-ups, redemption codes, and bill payments until the user is verified'
      ),
    },
    checkin: {
      label: t('Daily check-in'),
      description: t('Block daily check-in until the user is verified'),
    },
    aff_transfer: {
      label: t('Invitation quota transfer'),
      description: t(
        'Block transferring invitation quota until the user is verified'
      ),
    },
  }

  return (
    <SettingsSection title={t('Real-name verification')}>
      <FormNavigationGuard when={isDirty} />
      <Alert>
        <AlertDescription>
          {t(
            'The ID number is sent to the configured provider and stored only in masked form. Multi-node deployments must share SESSION_SECRET. Administrators are exempt from these restrictions.'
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
            <FormField
              control={form.control}
              name='enabled'
              render={({ field }) => (
                <SettingsSwitchItem>
                  <SettingsSwitchContent>
                    <FormLabel>{t('Enable real-name verification')}</FormLabel>
                    <FormDescription>
                      {t(
                        'Users verify their real name and ID number before using the restricted actions below'
                      )}
                    </FormDescription>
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
            <FormField
              control={form.control}
              name='personal_enabled'
              render={({ field }) => (
                <SettingsSwitchItem>
                  <SettingsSwitchContent>
                    <FormLabel>{t('Enable personal verification')}</FormLabel>
                    <FormDescription>
                      {t('Verify a real name and mainland China ID number')}
                    </FormDescription>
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
            <FormField
              control={form.control}
              name='enterprise_enabled'
              render={({ field }) => (
                <SettingsSwitchItem>
                  <SettingsSwitchContent>
                    <FormLabel>{t('Enable enterprise verification')}</FormLabel>
                    <FormDescription>
                      {t(
                        'Verify an enterprise name and unified social credit code'
                      )}
                    </FormDescription>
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
          </SettingsFormGrid>

          <div className='space-y-3'>
            <div className='space-y-1'>
              <h4 className='text-sm font-semibold'>
                {t('Restricted until verified')}
              </h4>
              <p className='text-muted-foreground text-xs'>
                {t(
                  'Selected actions are rejected for unverified users. Leave all unchecked to allow voluntary verification only.'
                )}
              </p>
            </div>
            <FormField
              control={form.control}
              name='restricted_actions'
              render={({ field }) => (
                <FormItem>
                  <div className='grid gap-2 sm:grid-cols-2'>
                    {IDENTITY_VERIFICATION_ACTIONS.map((action) => {
                      const checked = field.value.includes(action)
                      return (
                        <label
                          key={action}
                          className='hover:bg-muted/40 flex cursor-pointer items-start gap-2.5 rounded-xl border p-2.5'
                        >
                          <Checkbox
                            checked={checked}
                            aria-label={actionLabels[action].label}
                            onCheckedChange={(next) => {
                              if (next) {
                                field.onChange([
                                  ...field.value.filter(
                                    (item) => item !== action
                                  ),
                                  action,
                                ])
                                return
                              }
                              field.onChange(
                                field.value.filter((item) => item !== action)
                              )
                            }}
                            disabled={isSubmitting}
                          />
                          <span className='min-w-0 space-y-0.5'>
                            <span className='block text-sm font-medium'>
                              {actionLabels[action].label}
                            </span>
                            <span className='text-muted-foreground block text-xs'>
                              {actionLabels[action].description}
                            </span>
                          </span>
                        </label>
                      )
                    })}
                  </div>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>

          <div className='space-y-3'>
            <div className='space-y-1'>
              <h4 className='text-sm font-semibold'>
                {t('Personal verification interface')}
              </h4>
              <p className='text-muted-foreground text-xs'>
                {t(
                  'The backend posts the request body template to the endpoint and treats the value at the success path as verified when it matches one of the accepted values.'
                )}
              </p>
            </div>
            <div className='grid max-w-md gap-1.5'>
              <label
                className='text-sm font-medium'
                htmlFor='identity-verification-preset'
              >
                {t('Provider preset')}
              </label>
              <Select
                value={presetId}
                onValueChange={(value) => {
                  if (value) applyPreset(value)
                }}
                disabled={isSubmitting}
              >
                <SelectTrigger id='identity-verification-preset'>
                  <SelectValue
                    placeholder={t('Select a preset to fill the fields')}
                  />
                </SelectTrigger>
                <SelectContent>
                  {IDENTITY_VERIFICATION_PRESETS.map((preset) => (
                    <SelectItem key={preset.id} value={preset.id}>
                      {t(preset.label)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {presetId === 'apispace-identity-two' ? (
                <p className='text-muted-foreground text-xs'>
                  {t(
                    'APISpace: get the X-APISpace-Token from the APISpace console and paste it into API Key below, then save and test the interface.'
                  )}
                </p>
              ) : null}
            </div>
            <SettingsFormGrid>
              <FormField
                control={form.control}
                name='provider_name'
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('Provider name')}</FormLabel>
                    <FormControl>
                      <Input
                        placeholder={t('Shown only in the admin console')}
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name='content_type'
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('Request content type')}</FormLabel>
                    <Select
                      value={field.value}
                      onValueChange={field.onChange}
                      disabled={isSubmitting}
                    >
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value='application/json'>
                          {t('JSON')}
                        </SelectItem>
                        <SelectItem value='application/x-www-form-urlencoded'>
                          {t('Form URL encoded')}
                        </SelectItem>
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <SettingsFormGridItem span='full'>
                <FormField
                  control={form.control}
                  name='endpoint'
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('Endpoint')}</FormLabel>
                      <FormControl>
                        <Input
                          placeholder='https://verify.example.com/api'
                          autoComplete='off'
                          {...field}
                        />
                      </FormControl>
                      <FormDescription>
                        {t(
                          'HTTPS is required. Plain HTTP is accepted only for loopback hosts.'
                        )}
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </SettingsFormGridItem>
              <FormField
                control={form.control}
                name='api_key_header'
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('API key header')}</FormLabel>
                    <FormControl>
                      <Input
                        placeholder='Authorization'
                        autoComplete='off'
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name='api_key_prefix'
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('API key prefix')}</FormLabel>
                    <FormControl>
                      <Input
                        placeholder='Bearer '
                        autoComplete='off'
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name='api_key'
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('API key')}</FormLabel>
                    <FormControl>
                      <Input
                        type='password'
                        autoComplete='new-password'
                        placeholder={
                          values.api_key_configured
                            ? t('Configured; leave blank to keep it')
                            : t('Not configured')
                        }
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name='sign_mode'
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('Request signing')}</FormLabel>
                    <Select
                      value={field.value}
                      onValueChange={field.onChange}
                      disabled={isSubmitting}
                    >
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value='none'>{t('None')}</SelectItem>
                        <SelectItem value='hmac_sha256'>
                          {t('HMAC-SHA256')}
                        </SelectItem>
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name='sign_header'
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('Signature header')}</FormLabel>
                    <FormControl>
                      <Input placeholder='X-Signature' {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name='timestamp_header'
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('Timestamp header')}</FormLabel>
                    <FormControl>
                      <Input placeholder='X-Timestamp' {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name='sign_secret'
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('Signature secret')}</FormLabel>
                    <FormControl>
                      <Input
                        type='password'
                        autoComplete='new-password'
                        placeholder={
                          values.sign_secret_configured
                            ? t('Configured; leave blank to keep it')
                            : t('Not configured')
                        }
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name='success_path'
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('Response success path')}</FormLabel>
                    <FormControl>
                      <Input placeholder='code' autoComplete='off' {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name='success_values'
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('Accepted success values')}</FormLabel>
                    <FormControl>
                      <Input placeholder='true,1,0000' {...field} />
                    </FormControl>
                    <FormDescription>
                      {t('Separate multiple values with commas')}
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name='message_path'
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('Provider message path')}</FormLabel>
                    <FormControl>
                      <Input
                        placeholder='message'
                        autoComplete='off'
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <SettingsFormGridItem span='full'>
                <FormField
                  control={form.control}
                  name='headers'
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('Additional request headers')}</FormLabel>
                      <FormControl>
                        <Textarea rows={3} className='font-mono' {...field} />
                      </FormControl>
                      <FormDescription>
                        {t(
                          'JSON object of string values; Host, Content-Type and Content-Length are managed automatically'
                        )}
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </SettingsFormGridItem>
              <SettingsFormGridItem span='full'>
                <FormField
                  control={form.control}
                  name='body_template'
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('Request body template')}</FormLabel>
                      <FormControl>
                        <Textarea rows={3} className='font-mono' {...field} />
                      </FormControl>
                      <FormDescription>
                        {t(
                          'Supported placeholders: name, id_number, request_id, timestamp'
                        )}
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </SettingsFormGridItem>
            </SettingsFormGrid>
          </div>

          <div className='space-y-3'>
            <div className='space-y-1'>
              <h4 className='text-sm font-semibold'>
                {t('Enterprise verification interface')}
              </h4>
              <p className='text-muted-foreground text-xs'>
                {t(
                  'The enterprise provider reuses the API key, signing and timeout settings above, with its own endpoint and response mapping.'
                )}
              </p>
            </div>
            <div className='grid max-w-md gap-1.5'>
              <label
                className='text-sm font-medium'
                htmlFor='identity-verification-enterprise-preset'
              >
                {t('Enterprise provider preset')}
              </label>
              <Select
                value={enterprisePresetId}
                onValueChange={(value) => {
                  if (value) applyEnterprisePreset(value)
                }}
                disabled={isSubmitting}
              >
                <SelectTrigger id='identity-verification-enterprise-preset'>
                  <SelectValue
                    placeholder={t('Select a preset to fill the fields')}
                  />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {IDENTITY_VERIFICATION_ENTERPRISE_PRESETS.map((preset) => (
                      <SelectItem key={preset.id} value={preset.id}>
                        {t(preset.label)}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
              {enterprisePresetId === 'apispace-enterprise-four' ? (
                <p className='text-muted-foreground text-xs'>
                  {t(
                    'APISpace: get the X-APISpace-Token from the APISpace console and paste it into API Key below, then save and test the interface.'
                  )}
                </p>
              ) : null}
            </div>
            <SettingsFormGrid>
              <SettingsFormGridItem span='full'>
                <FormField
                  control={form.control}
                  name='enterprise_endpoint'
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('Enterprise endpoint')}</FormLabel>
                      <FormControl>
                        <Input
                          placeholder='https://verify.example.com/enterprise'
                          autoComplete='off'
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </SettingsFormGridItem>
              <FormField
                control={form.control}
                name='enterprise_content_type'
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>
                      {t('Enterprise request content type')}
                    </FormLabel>
                    <Select
                      value={field.value}
                      onValueChange={field.onChange}
                      disabled={isSubmitting}
                    >
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value='application/json'>
                          {t('JSON')}
                        </SelectItem>
                        <SelectItem value='application/x-www-form-urlencoded'>
                          {t('Form URL encoded')}
                        </SelectItem>
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name='enterprise_success_path'
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>
                      {t('Enterprise response success path')}
                    </FormLabel>
                    <FormControl>
                      <Input
                        placeholder='data.valid'
                        autoComplete='off'
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name='enterprise_success_values'
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>
                      {t('Enterprise accepted success values')}
                    </FormLabel>
                    <FormControl>
                      <Input placeholder='true,1' {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name='enterprise_message_path'
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>
                      {t('Enterprise provider message path')}
                    </FormLabel>
                    <FormControl>
                      <Input
                        placeholder='message'
                        autoComplete='off'
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <SettingsFormGridItem span='full'>
                <FormField
                  control={form.control}
                  name='enterprise_headers'
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>
                        {t('Enterprise additional request headers')}
                      </FormLabel>
                      <FormControl>
                        <Textarea rows={2} className='font-mono' {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </SettingsFormGridItem>
              <SettingsFormGridItem span='full'>
                <FormField
                  control={form.control}
                  name='enterprise_body_template'
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>
                        {t('Enterprise request body template')}
                      </FormLabel>
                      <FormControl>
                        <Textarea rows={3} className='font-mono' {...field} />
                      </FormControl>
                      <FormDescription>
                        {t(
                          'Supported placeholders: enterprise_name, credit_code, legal_person_name, legal_person_id_number, request_id, timestamp'
                        )}
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </SettingsFormGridItem>
            </SettingsFormGrid>
          </div>

          <div className='space-y-3'>
            <div className='space-y-1'>
              <h4 className='text-sm font-semibold'>
                {t('Limits and lockout')}
              </h4>
              <p className='text-muted-foreground text-xs'>
                {t(
                  'These limits apply to each account and are enforced on the server.'
                )}
              </p>
            </div>
            <SettingsFormGrid>
              <FormField
                control={form.control}
                name='timeout_seconds'
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('Request timeout (seconds)')}</FormLabel>
                    <FormControl>
                      <Input type='number' min={1} max={30} {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name='max_attempts_per_hour'
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('Attempts per hour')}</FormLabel>
                    <FormControl>
                      <Input type='number' min={1} max={100} {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name='lock_after_failures'
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('Failures before lockout')}</FormLabel>
                    <FormControl>
                      <Input type='number' min={1} max={20} {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name='lock_minutes'
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('Lockout duration (minutes)')}</FormLabel>
                    <FormControl>
                      <Input type='number' min={0} max={1440} {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </SettingsFormGrid>
          </div>

          <div className='space-y-3 rounded-xl border p-3'>
            <div className='space-y-1'>
              <h4 className='text-sm font-semibold'>
                {t('Test the verification interface')}
              </h4>
              <p className='text-muted-foreground text-xs'>
                {t(
                  'Save the configuration first, then send sample data to the provider. Nothing is stored.'
                )}
              </p>
            </div>
            <div className='grid max-w-md gap-1.5'>
              <label
                className='text-sm font-medium'
                htmlFor='identity-verification-test-type'
              >
                {t('Test verification type')}
              </label>
              <Select
                value={testType}
                onValueChange={(value) => {
                  if (value) setTestType(value as 'personal' | 'enterprise')
                }}
              >
                <SelectTrigger id='identity-verification-test-type'>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value='personal'>
                    {t('Personal verification')}
                  </SelectItem>
                  <SelectItem value='enterprise'>
                    {t('Enterprise verification')}
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
            {testType === 'enterprise' ? (
              <div className='grid gap-2 sm:grid-cols-2'>
                <Input
                  value={testEnterpriseName}
                  onChange={(event) =>
                    setTestEnterpriseName(event.target.value)
                  }
                  placeholder={t('Sample enterprise name')}
                  autoComplete='off'
                />
                <Input
                  value={testCreditCode}
                  onChange={(event) => setTestCreditCode(event.target.value)}
                  placeholder={t('Sample unified social credit code')}
                  autoComplete='off'
                />
                {enterpriseRequiresLegalPerson ? (
                  <>
                    <Input
                      aria-label={t('Sample legal representative name')}
                      value={testLegalPersonName}
                      onChange={(event) =>
                        setTestLegalPersonName(event.target.value)
                      }
                      placeholder={t('Sample legal representative name')}
                      autoComplete='off'
                    />
                    <Input
                      aria-label={t('Sample legal representative ID number')}
                      value={testLegalPersonIdNumber}
                      onChange={(event) =>
                        setTestLegalPersonIdNumber(event.target.value)
                      }
                      placeholder={t('Sample legal representative ID number')}
                      autoComplete='off'
                      maxLength={18}
                    />
                  </>
                ) : null}
              </div>
            ) : (
              <div className='grid gap-2 sm:grid-cols-2'>
                <Input
                  value={testName}
                  onChange={(event) => setTestName(event.target.value)}
                  placeholder={t('Sample real name')}
                  autoComplete='off'
                />
                <Input
                  value={testIdNumber}
                  onChange={(event) => setTestIdNumber(event.target.value)}
                  placeholder={t('Sample ID number')}
                  autoComplete='off'
                />
              </div>
            )}
            <div className='flex flex-wrap items-center gap-2'>
              <Button
                type='button'
                variant='outline'
                onClick={() => void runTest()}
                disabled={
                  testing ||
                  (testType === 'enterprise'
                    ? !testEnterpriseName.trim() ||
                      !testCreditCode.trim() ||
                      (enterpriseRequiresLegalPerson &&
                        (!testLegalPersonName.trim() ||
                          !testLegalPersonIdNumber.trim()))
                    : !testName.trim() || !testIdNumber.trim())
                }
              >
                {testing && <Loader2 className='size-4 animate-spin' />}
                {t('Send test request')}
              </Button>
              {testResult && (
                <p
                  className={
                    testResult.matched
                      ? 'text-sm text-emerald-600'
                      : 'text-destructive text-sm'
                  }
                >
                  {testResult.matched
                    ? t('The provider matched the identity')
                    : t('The provider did not match the identity')}
                  {' · HTTP '}
                  {testResult.http_status}
                  {testResult.provider_message
                    ? ` · ${testResult.provider_message}`
                    : ''}
                </p>
              )}
            </div>
          </div>
        </SettingsForm>
      </Form>
    </SettingsSection>
  )
}
