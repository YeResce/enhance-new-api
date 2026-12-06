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
import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, CheckCircle2, CircleX, Info } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Dialog } from '@/components/dialog'
import { Button } from '@/components/ui/button'
import { normalizeInterfaceLanguage } from '@/i18n/languages'
import { resolveLocalizedText } from '@/lib/localized-text'
import { requireServerSuccess } from '@/lib/server-error-message'
import { useAuthStore } from '@/stores/auth-store'

import { getCurrentUserNotifications, type PublicNotification } from '../api'

const STORAGE_PREFIX = 'new-api:notifications:'
const EMPTY_SEEN_NOTIFICATION_IDS: string[] = []

const statusStyles = {
  info: {
    icon: Info,
    label: 'Info',
    iconClass: 'bg-info/10 text-info',
    borderClass: 'border-info/30',
  },
  success: {
    icon: CheckCircle2,
    label: 'Success',
    iconClass: 'bg-success/10 text-success',
    borderClass: 'border-success/30',
  },
  warning: {
    icon: AlertTriangle,
    label: 'Warning',
    iconClass: 'bg-warning/10 text-warning',
    borderClass: 'border-warning/30',
  },
  error: {
    icon: CircleX,
    label: 'Error',
    iconClass: 'bg-destructive/10 text-destructive',
    borderClass: 'border-destructive/30',
  },
} as const

function readSeenNotificationIDs(storageKey: string): string[] {
  if (!storageKey) return []
  try {
    const value: unknown = JSON.parse(
      window.localStorage.getItem(storageKey) ?? '[]'
    )
    if (!Array.isArray(value)) return []
    return value.filter((item): item is string => typeof item === 'string')
  } catch {
    return []
  }
}

export function NotificationPopup() {
  const { t, i18n } = useTranslation()
  const userID = useAuthStore((state) => state.auth.user?.id)
  const storageKey = userID ? STORAGE_PREFIX + userID : ''
  const [seenState, setSeenState] = useState(() => ({
    storageKey,
    ids: readSeenNotificationIDs(storageKey),
  }))

  const { data } = useQuery({
    queryKey: ['current-user-notifications', userID],
    enabled: userID !== undefined,
    queryFn: async () =>
      requireServerSuccess(await getCurrentUserNotifications()),
    staleTime: 60 * 1000,
    refetchOnWindowFocus: false,
  })

  useEffect(() => {
    setSeenState({ storageKey, ids: readSeenNotificationIDs(storageKey) })
  }, [storageKey])

  const seenIDs =
    seenState.storageKey === storageKey
      ? seenState.ids
      : EMPTY_SEEN_NOTIFICATION_IDS

  const pendingNotifications = useMemo(() => {
    const seen = new Set(seenIDs)
    return [...(data?.data ?? [])]
      .filter((notification) => !seen.has(notification.id))
      .sort(
        (left, right) =>
          new Date(left.publishDate).getTime() -
          new Date(right.publishDate).getTime()
      )
  }, [data?.data, seenIDs])

  const currentNotification: PublicNotification | undefined =
    pendingNotifications[0]
  const language = normalizeInterfaceLanguage(
    i18n.resolvedLanguage || i18n.language
  )
  const title = currentNotification
    ? resolveLocalizedText(currentNotification.title, language)
    : ''
  const content = currentNotification
    ? resolveLocalizedText(currentNotification.content, language)
    : ''
  const style = currentNotification
    ? statusStyles[currentNotification.type]
    : statusStyles.info
  const StatusIcon = style.icon

  const markAsRead = (notificationID: string) => {
    const currentIDs = seenState.storageKey === storageKey ? seenState.ids : []
    if (currentIDs.includes(notificationID)) return
    const next = [...currentIDs, notificationID]
    if (storageKey) {
      try {
        window.localStorage.setItem(storageKey, JSON.stringify(next))
      } catch {
        // Private browsing and storage restrictions should not block closing.
      }
    }
    setSeenState({ storageKey, ids: next })
  }

  const handleOpenChange = (open: boolean) => {
    if (!open && currentNotification) {
      markAsRead(currentNotification.id)
    }
  }

  return (
    <Dialog
      open={currentNotification !== undefined}
      onOpenChange={handleOpenChange}
      title={title}
      description={t('System notification')}
      contentClassName={`max-w-lg border-l-4 ${style.borderClass}`}
      bodyClassName='space-y-4'
      footer={
        <Button
          onClick={() =>
            currentNotification && markAsRead(currentNotification.id)
          }
        >
          {t('Close')}
        </Button>
      }
    >
      <div className='flex items-start gap-3'>
        <div
          className={`flex size-10 shrink-0 items-center justify-center rounded-full ${style.iconClass}`}
          role='img'
          aria-label={t(style.label)}
        >
          <StatusIcon className='size-5' />
        </div>
        <p className='min-w-0 flex-1 text-sm leading-6 whitespace-pre-wrap'>
          {content}
        </p>
      </div>
    </Dialog>
  )
}
