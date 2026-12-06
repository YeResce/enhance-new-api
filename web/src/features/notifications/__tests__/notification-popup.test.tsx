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
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createInstance } from 'i18next'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'
import { notify } from '@/lib/notify'
import { useAuthStore } from '@/stores/auth-store'

import type { PublicNotification } from '../api'
import { NotificationPopup } from '../components/notification-popup'

const toastMethods = vi.hoisted(() => ({
  info: vi.fn(),
  success: vi.fn(),
  warning: vi.fn(),
  error: vi.fn(),
}))

vi.mock('sonner', () => ({ toast: toastMethods }))

const notification = (
  id: string,
  type: PublicNotification['type'],
  publishDate: string,
  title: Record<string, string> = { en: id },
  content: Record<string, string> = { en: `${id} content` }
): PublicNotification => ({ id, type, publishDate, title, content })

async function mountPopup(language = 'en') {
  const i18n = createInstance()
  await i18n.use(initReactI18next).init({
    lng: language,
    fallbackLng: 'en',
    resources: {
      en: { translation: {} },
      zhCN: { translation: {} },
    },
  })
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  const rendered = render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={queryClient}>
        <NotificationPopup />
      </QueryClientProvider>
    </I18nextProvider>
  )
  return { i18n, queryClient, unmount: rendered.unmount }
}

function mockNotifications(notifications: PublicNotification[]) {
  vi.spyOn(api, 'get').mockResolvedValue({
    data: { success: true, message: '', data: notifications },
  } as never)
}

afterEach(() => {
  cleanup()
  useAuthStore.getState().auth.reset()
  window.localStorage.clear()
  vi.restoreAllMocks()
  vi.clearAllMocks()
})

describe('notification popup', () => {
  it('shows localized text with English fallback and the warning status style', async () => {
    useAuthStore.getState().auth.setUser({ id: 4, username: 'reader', role: 1 })
    mockNotifications([
      notification(
        'warning',
        'warning',
        '2026-12-01T00:00:00Z',
        { en: 'English title', zhCN: '中文标题' },
        { en: 'English body' }
      ),
    ])

    await mountPopup('zhCN')

    expect(await screen.findByText('中文标题')).toBeVisible()
    expect(screen.getByText('English body')).toBeVisible()
    expect(screen.getByRole('img', { name: 'Warning' })).toHaveClass(
      'text-warning'
    )
  })

  it.each([
    ['info', 'Info', 'text-info'],
    ['success', 'Success', 'text-success'],
    ['warning', 'Warning', 'text-warning'],
    ['error', 'Error', 'text-destructive'],
  ] as const)(
    'renders the %s status with its matching accessible label and style',
    async (type, label, styleClass) => {
      useAuthStore
        .getState()
        .auth.setUser({ id: 5, username: 'reader', role: 1 })
      mockNotifications([notification(type, type, '2026-12-01T00:00:00Z')])

      await mountPopup()

      expect(await screen.findByRole('img', { name: label })).toHaveClass(
        styleClass
      )
    }
  )

  it('queues notifications by publication time and persists reads for the same account', async () => {
    useAuthStore.getState().auth.setUser({ id: 6, username: 'reader', role: 1 })
    mockNotifications([
      notification('later', 'success', '2026-12-02T00:00:00Z'),
      notification('earlier', 'info', '2026-12-01T00:00:00Z'),
    ])
    const user = userEvent.setup()

    const firstMount = await mountPopup()

    expect(
      await screen.findByRole('heading', { name: 'earlier' })
    ).toBeVisible()
    await user.keyboard('{Escape}')
    expect(await screen.findByRole('heading', { name: 'later' })).toBeVisible()
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(window.localStorage.getItem('new-api:notifications:6')).toBe(
      '["earlier","later"]'
    )
    firstMount.unmount()
    firstMount.queryClient.clear()

    mockNotifications([
      notification('later', 'success', '2026-12-02T00:00:00Z'),
      notification('earlier', 'info', '2026-12-01T00:00:00Z'),
    ])
    const secondMount = await mountPopup()
    await waitFor(() =>
      expect(
        secondMount.queryClient.getQueryState(['current-user-notifications', 6])
          ?.status
      ).toBe('success')
    )

    expect(screen.queryByRole('dialog')).toBeNull()
    secondMount.unmount()
  })

  it('keeps read state isolated between accounts in the same browser', async () => {
    useAuthStore.getState().auth.setUser({ id: 7, username: 'first', role: 1 })
    mockNotifications([
      notification('shared-id', 'info', '2026-12-01T00:00:00Z'),
    ])
    await mountPopup()
    const user = userEvent.setup()
    await screen.findByRole('dialog')
    await user.keyboard('{Escape}')
    await waitFor(() =>
      expect(window.localStorage.getItem('new-api:notifications:7')).toBe(
        '["shared-id"]'
      )
    )
    useAuthStore.getState().auth.setUser({ id: 8, username: 'second', role: 1 })

    expect(
      await screen.findByRole('heading', { name: 'shared-id' })
    ).toBeVisible()
  })
})

describe('notify API', () => {
  it('forwards all status types and optional toast settings to Sonner', () => {
    const options = { title: 'Update', description: 'Details', duration: 4000 }

    notify.info(options)
    notify.success(options)
    notify.warning(options)
    notify.error(options)

    for (const method of ['info', 'success', 'warning', 'error'] as const) {
      expect(toastMethods[method]).toHaveBeenCalledWith('Update', {
        description: 'Details',
        duration: 4000,
      })
    }
  })
})
