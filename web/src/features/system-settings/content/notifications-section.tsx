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
import { useQuery } from '@tanstack/react-query'
import {
  CheckCircle2,
  CircleAlert,
  CircleX,
  Info,
  Plus,
  Save,
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { z } from 'zod'

import { StaticDataTable } from '@/components/data-table/static/static-data-table'
import { StaticRowActions } from '@/components/data-table/static/static-row-actions'
import { Dialog } from '@/components/dialog'
import { MultiSelect, type Option } from '@/components/multi-select'
import { StatusBadge } from '@/components/status-badge'
import { Button } from '@/components/ui/button'
import { Form } from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { getGroups, searchUsers } from '@/features/users/api'
import { useDebounce } from '@/hooks/use-debounce'
import { toIntlLocale } from '@/i18n/languages'
import { handleServerError } from '@/lib/handle-server-error'
import { resolveLocalizedText } from '@/lib/localized-text'
import { requireServerSuccess } from '@/lib/server-error-message'

import { SettingsSwitchField } from '../components/settings-form-layout'
import { SettingsSection } from '../components/settings-section'
import { useUpdateOption } from '../hooks/use-update-option'

const notificationLanguages = [
  { code: 'en', label: 'English' },
  { code: 'zhCN', label: '简体中文' },
  { code: 'zhTW', label: '繁體中文' },
  { code: 'fr', label: 'Français' },
  { code: 'ru', label: 'Русский' },
  { code: 'ja', label: '日本語' },
  { code: 'vi', label: 'Tiếng Việt' },
] as const

const notificationTypeOptions = [
  { value: 'info', label: 'Info', variant: 'info' as const, icon: Info },
  {
    value: 'success',
    label: 'Success',
    variant: 'success' as const,
    icon: CheckCircle2,
  },
  {
    value: 'warning',
    label: 'Warning',
    variant: 'warning' as const,
    icon: CircleAlert,
  },
  {
    value: 'error',
    label: 'Error',
    variant: 'danger' as const,
    icon: CircleX,
  },
] as const

type NotificationType = (typeof notificationTypeOptions)[number]['value']

type Notification = {
  id: string
  type: NotificationType
  title: Record<string, string>
  content: Record<string, string>
  audience: {
    all_users: boolean
    groups: string[]
    user_ids: number[]
  }
  publishDate: string
}

type NotificationsSectionProps = {
  enabled: boolean
  data: string
}

const notificationSchema = z
  .object({
    type: z.enum(['info', 'success', 'warning', 'error']),
    title: z.record(z.string(), z.string()),
    content: z.record(z.string(), z.string()),
    audience: z.object({
      all_users: z.boolean(),
      groups: z.array(z.string()),
      user_ids: z.array(z.string()),
    }),
  })
  .superRefine((value, context) => {
    if (!value.title.en?.trim()) {
      context.addIssue({
        code: 'custom',
        path: ['title', 'en'],
        message: 'English title is required',
      })
    }
    if (!value.content.en?.trim()) {
      context.addIssue({
        code: 'custom',
        path: ['content', 'en'],
        message: 'English content is required',
      })
    }
    if (
      !value.audience.all_users &&
      value.audience.groups.length === 0 &&
      value.audience.user_ids.length === 0
    ) {
      context.addIssue({
        code: 'custom',
        path: ['audience'],
        message: 'Select at least one recipient',
      })
    }
  })

type NotificationFormValues = z.infer<typeof notificationSchema>

function createEmptyTranslations(): Record<string, string> {
  return {
    en: '',
    zhCN: '',
    zhTW: '',
    fr: '',
    ru: '',
    ja: '',
    vi: '',
  }
}

function createDefaultFormValues(): NotificationFormValues {
  return {
    type: 'info',
    title: createEmptyTranslations(),
    content: createEmptyTranslations(),
    audience: {
      all_users: false,
      groups: [],
      user_ids: [],
    },
  }
}

function parseNotifications(value: string): Notification[] {
  try {
    const parsed: unknown = JSON.parse(value || '[]')
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (item): item is Notification =>
        typeof item === 'object' &&
        item !== null &&
        typeof (item as Notification).id === 'string'
    )
  } catch {
    return []
  }
}

function getNotificationTypeOption(type: NotificationType) {
  return notificationTypeOptions.find((option) => option.value === type)
}

export function NotificationsSection(props: NotificationsSectionProps) {
  const { t, i18n } = useTranslation()
  const updateOption = useUpdateOption()
  const [notifications, setNotifications] = useState<Notification[]>([])
  const [isEnabled, setIsEnabled] = useState(props.enabled)
  const [hasChanges, setHasChanges] = useState(false)
  const [showDialog, setShowDialog] = useState(false)
  const [editingNotification, setEditingNotification] =
    useState<Notification | null>(null)
  const [userSearch, setUserSearch] = useState('')
  const debouncedUserSearch = useDebounce(userSearch, 300)

  const form = useForm<NotificationFormValues>({
    resolver: zodResolver(notificationSchema),
    defaultValues: createDefaultFormValues(),
  })
  const selectedUserIDs = form.watch('audience.user_ids')

  const { data: groupsData } = useQuery({
    queryKey: ['notification-groups'],
    queryFn: async () => requireServerSuccess(await getGroups()),
    staleTime: 5 * 60 * 1000,
  })

  const { data: usersData, isFetching: isFetchingUsers } = useQuery({
    queryKey: ['notification-users', debouncedUserSearch],
    enabled: showDialog && debouncedUserSearch.trim().length > 0,
    queryFn: async () =>
      requireServerSuccess(
        await searchUsers({
          keyword: debouncedUserSearch.trim(),
          page_size: 20,
        })
      ),
  })

  const groupOptions = useMemo<Option[]>(
    () =>
      (groupsData?.data ?? []).map((group) => ({
        value: group,
        label: group,
      })),
    [groupsData?.data]
  )

  const userOptions = useMemo<Option[]>(() => {
    const options = (usersData?.data?.items ?? []).map((user) => ({
      value: String(user.id),
      label: user.display_name
        ? `${user.display_name} (@${user.username})`
        : `#${user.id} @${user.username}`,
      hint: `#${user.id}`,
    }))
    const optionValues = new Set(options.map((option) => option.value))
    for (const userID of selectedUserIDs ?? []) {
      if (!optionValues.has(userID)) {
        options.push({ value: userID, label: `#${userID}`, hint: `#${userID}` })
      }
    }
    return options
  }, [selectedUserIDs, usersData?.data?.items])

  useEffect(() => {
    setNotifications(parseNotifications(props.data))
  }, [props.data])

  useEffect(() => {
    setIsEnabled(props.enabled)
  }, [props.enabled])

  const sortedNotifications = useMemo(
    () =>
      [...notifications].sort(
        (left, right) =>
          new Date(left.publishDate).getTime() -
          new Date(right.publishDate).getTime()
      ),
    [notifications]
  )

  const handleToggleEnabled = async (checked: boolean) => {
    try {
      await updateOption.mutateAsync({
        key: 'console_setting.notifications_enabled',
        value: checked,
      })
      setIsEnabled(checked)
    } catch (error) {
      handleServerError(error, t('Failed to update setting'))
    }
  }

  const openAddDialog = () => {
    setEditingNotification(null)
    setUserSearch('')
    form.reset(createDefaultFormValues())
    setShowDialog(true)
  }

  const openEditDialog = (notification: Notification) => {
    setEditingNotification(notification)
    setUserSearch('')
    form.reset({
      type: notification.type,
      title: { ...createEmptyTranslations(), ...notification.title },
      content: { ...createEmptyTranslations(), ...notification.content },
      audience: {
        all_users: notification.audience.all_users,
        groups: notification.audience.groups ?? [],
        user_ids: (notification.audience.user_ids ?? []).map(String),
      },
    })
    setShowDialog(true)
  }

  const handleSubmit = (values: NotificationFormValues) => {
    const notification: Notification = {
      id:
        editingNotification?.id ??
        crypto.randomUUID?.() ??
        `notification-${Date.now()}`,
      type: values.type,
      title: values.title,
      content: values.content,
      publishDate: editingNotification?.publishDate ?? new Date().toISOString(),
      audience: {
        all_users: values.audience.all_users,
        groups: values.audience.groups,
        user_ids: values.audience.user_ids.map(Number),
      },
    }
    setNotifications((current) =>
      editingNotification
        ? current.map((item) =>
            item.id === editingNotification.id ? notification : item
          )
        : [...current, notification]
    )
    setHasChanges(true)
    setShowDialog(false)
  }

  const handleDelete = (id: string) => {
    setNotifications((current) => current.filter((item) => item.id !== id))
    setHasChanges(true)
  }

  const handleSave = async () => {
    try {
      await updateOption.mutateAsync({
        key: 'console_setting.notifications',
        value: JSON.stringify(notifications),
      })
      setHasChanges(false)
    } catch (error) {
      handleServerError(error, t('Failed to save notifications'))
    }
  }

  return (
    <SettingsSection title={t('Notifications')}>
      <div className='space-y-4'>
        <div className='flex flex-wrap items-center justify-between gap-2'>
          <div className='flex flex-wrap items-center gap-2'>
            <Button onClick={openAddDialog} size='sm'>
              <Plus className='mr-2 size-4' />
              {t('Add Notification')}
            </Button>
            <Button
              onClick={handleSave}
              size='sm'
              variant='secondary'
              disabled={!hasChanges || updateOption.isPending}
            >
              <Save className='mr-2 size-4' />
              {updateOption.isPending ? t('Saving...') : t('Save Settings')}
            </Button>
          </div>
          <SettingsSwitchField
            checked={isEnabled}
            onCheckedChange={handleToggleEnabled}
            label={t('Enabled')}
            description={t(
              'Users see matching notifications when they next open the application.'
            )}
            className='py-0'
          />
        </div>

        <StaticDataTable
          data={sortedNotifications}
          getRowKey={(notification) => notification.id}
          emptyContent={t(
            'No notifications yet. Click "Add Notification" to create one.'
          )}
          columns={[
            {
              id: 'title',
              header: t('Title'),
              cellClassName: 'max-w-xs truncate',
              cell: (notification) =>
                resolveLocalizedText(notification.title, 'en'),
            },
            {
              id: 'publish-date',
              header: t('Publish Date'),
              cell: (notification) =>
                new Date(notification.publishDate).toLocaleString(
                  toIntlLocale(i18n.resolvedLanguage || i18n.language)
                ),
            },
            {
              id: 'type',
              header: t('Type'),
              cell: (notification) => {
                const option = getNotificationTypeOption(notification.type)
                return (
                  <StatusBadge
                    label={option ? t(option.label) : notification.type}
                    variant={option?.variant ?? 'neutral'}
                    copyable={false}
                  />
                )
              },
            },
            {
              id: 'audience',
              header: t('Recipients'),
              cell: (notification) => {
                if (notification.audience.all_users) return t('All users')
                const count =
                  notification.audience.groups.length +
                  notification.audience.user_ids.length
                return t('{{count}} selected', { count })
              },
            },
            {
              id: 'actions',
              header: t('Actions'),
              cell: (notification) => (
                <StaticRowActions
                  editLabel={t('Edit')}
                  deleteLabel={t('Delete')}
                  menuLabel={t('Open menu')}
                  onEdit={() => openEditDialog(notification)}
                  onDelete={() => handleDelete(notification.id)}
                />
              ),
            },
          ]}
        />
      </div>

      <Dialog
        open={showDialog}
        onOpenChange={setShowDialog}
        title={
          editingNotification ? t('Edit Notification') : t('Add Notification')
        }
        description={t(
          'Create a multilingual notification for selected users.'
        )}
        contentClassName='max-w-4xl'
        contentHeight='min(80vh, 52rem)'
        footer={
          <>
            <Button
              type='button'
              variant='outline'
              onClick={() => setShowDialog(false)}
            >
              {t('Cancel')}
            </Button>
            <Button type='submit' form='notification-form'>
              {editingNotification ? t('Update') : t('Add')}
            </Button>
          </>
        }
      >
        <Form {...form}>
          <form
            id='notification-form'
            onSubmit={form.handleSubmit(handleSubmit)}
            className='space-y-6'
          >
            <div className='grid gap-2'>
              <label
                htmlFor='notification-type'
                className='text-sm font-medium'
              >
                {t('Type')}
              </label>
              <Select
                value={form.watch('type')}
                onValueChange={(value) =>
                  form.setValue('type', value as NotificationType, {
                    shouldDirty: true,
                  })
                }
                items={notificationTypeOptions.map((option) => ({
                  value: option.value,
                  label: t(option.label),
                }))}
              >
                <SelectTrigger id='notification-type' className='w-full'>
                  <SelectValue placeholder={t('Select notification type')} />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {notificationTypeOptions.map((option) => {
                      const Icon = option.icon
                      return (
                        <SelectItem key={option.value} value={option.value}>
                          <span className='flex items-center gap-2'>
                            <Icon className='size-4' aria-hidden='true' />
                            {t(option.label)}
                          </span>
                        </SelectItem>
                      )
                    })}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>

            <div className='space-y-4'>
              <div>
                <h4 className='text-sm font-semibold'>{t('Titles')}</h4>
                <p className='text-muted-foreground text-xs'>
                  {t(
                    'English is required. Other languages fall back to English.'
                  )}
                </p>
              </div>
              <div className='grid gap-4 md:grid-cols-2'>
                {notificationLanguages.map((language) => {
                  const fieldName = `title.${language.code}` as const
                  return (
                    <div key={language.code} className='grid gap-2'>
                      <label
                        htmlFor={`notification-title-${language.code}`}
                        className='text-sm font-medium'
                      >
                        {language.label}
                        {language.code === 'en' ? ' *' : ''}
                      </label>
                      <Input
                        id={`notification-title-${language.code}`}
                        {...form.register(fieldName)}
                        placeholder={t('Notification title')}
                        aria-invalid={
                          language.code === 'en' &&
                          Boolean(form.formState.errors.title?.en)
                        }
                      />
                      {language.code === 'en' &&
                      form.formState.errors.title?.en?.message ? (
                        <p className='text-destructive text-sm'>
                          {t(form.formState.errors.title.en.message)}
                        </p>
                      ) : null}
                    </div>
                  )
                })}
              </div>
            </div>

            <div className='space-y-4'>
              <div>
                <h4 className='text-sm font-semibold'>{t('Content')}</h4>
                <p className='text-muted-foreground text-xs'>
                  {t(
                    'English is required. Other languages fall back to English.'
                  )}
                </p>
              </div>
              <div className='grid gap-4 md:grid-cols-2'>
                {notificationLanguages.map((language) => {
                  const fieldName = `content.${language.code}` as const
                  return (
                    <div key={language.code} className='grid gap-2'>
                      <label
                        htmlFor={`notification-content-${language.code}`}
                        className='text-sm font-medium'
                      >
                        {language.label}
                        {language.code === 'en' ? ' *' : ''}
                      </label>
                      <Textarea
                        id={`notification-content-${language.code}`}
                        rows={4}
                        {...form.register(fieldName)}
                        placeholder={t('Notification content')}
                        aria-invalid={
                          language.code === 'en' &&
                          Boolean(form.formState.errors.content?.en)
                        }
                      />
                      {language.code === 'en' &&
                      form.formState.errors.content?.en?.message ? (
                        <p className='text-destructive text-sm'>
                          {t(form.formState.errors.content.en.message)}
                        </p>
                      ) : null}
                    </div>
                  )
                })}
              </div>
            </div>

            <div className='space-y-4'>
              <div>
                <h4 className='text-sm font-semibold'>{t('Recipients')}</h4>
                <p className='text-muted-foreground text-xs'>
                  {t('Multiple recipient groups and accounts are combined.')}
                </p>
              </div>
              <SettingsSwitchField
                checked={form.watch('audience.all_users')}
                onCheckedChange={(checked) =>
                  form.setValue('audience.all_users', checked, {
                    shouldDirty: true,
                  })
                }
                label={t('All users')}
              />
              <div className='grid gap-2'>
                <label className='text-sm font-medium'>
                  {t('User groups')}
                </label>
                <MultiSelect
                  options={groupOptions}
                  selected={form.watch('audience.groups')}
                  onChange={(groups) =>
                    form.setValue('audience.groups', groups, {
                      shouldDirty: true,
                    })
                  }
                  placeholder={t('Select user groups')}
                />
              </div>
              <div className='grid gap-2'>
                <label
                  htmlFor='notification-user-search'
                  className='text-sm font-medium'
                >
                  {t('Specific accounts')}
                </label>
                <p className='text-muted-foreground text-xs'>
                  {isFetchingUsers
                    ? t('Searching users...')
                    : t('Search by username, display name, email, or ID.')}
                </p>
                <Input
                  id='notification-user-search'
                  value={userSearch}
                  onChange={(event) => setUserSearch(event.target.value)}
                  placeholder={t('Search users')}
                />
                <MultiSelect
                  options={userOptions}
                  selected={selectedUserIDs ?? []}
                  onChange={(userIDs) =>
                    form.setValue('audience.user_ids', userIDs, {
                      shouldDirty: true,
                    })
                  }
                  placeholder={t('Select accounts')}
                  renderSelectedSummary={(values) =>
                    t('{{count}} accounts selected', {
                      count: values.length,
                    })
                  }
                />
              </div>
              {form.formState.errors.audience?.message ? (
                <p className='text-destructive text-sm' role='alert'>
                  {t(form.formState.errors.audience.message)}
                </p>
              ) : null}
            </div>
          </form>
        </Form>
      </Dialog>
    </SettingsSection>
  )
}
