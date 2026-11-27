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
import { cleanup, render, screen } from '@testing-library/react'
import i18next from 'i18next'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'
import { useAuthStore } from '@/stores/auth-store'
import { useSystemConfigStore } from '@/stores/system-config-store'

import { SummaryCards } from '../summary-cards'

let client: QueryClient

beforeEach(() => {
  useSystemConfigStore.setState(useSystemConfigStore.getInitialState(), true)
  window.localStorage.clear()
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  vi.spyOn(api, 'get').mockImplementation(async (url) => {
    if (url === '/api/status') {
      return { data: { data: { display_in_currency: false } } }
    }
    if (url === '/api/data/self') {
      return { data: { success: true, data: [] } }
    }
    throw new Error(`Unexpected overview request: ${url}`)
  })
})

afterEach(() => {
  cleanup()
  client.clear()
  useAuthStore.setState(useAuthStore.getInitialState(), true)
  useSystemConfigStore.setState(useSystemConfigStore.getInitialState(), true)
  window.localStorage.clear()
})

function renderSummaryCards() {
  return render(
    <QueryClientProvider client={client}>
      <SummaryCards />
    </QueryClientProvider>
  )
}

describe('overview summary cards', () => {
  it('shows the balance card with a health tag beside the three usage counters', async () => {
    useAuthStore.getState().auth.setUser({
      id: 1,
      username: 'dashboard-user',
      role: 1,
      quota: 1000000,
      used_quota: 1000,
      request_count: 42,
    })

    renderSummaryCards()

    expect(await screen.findByText('Credit remaining')).toBeVisible()
    expect(screen.getByText('Last 24h usage')).toBeVisible()
    expect(screen.getByText('Historical Usage')).toBeVisible()
    expect(screen.getByText('Request Count')).toBeVisible()
    expect(await screen.findByText('Healthy')).toBeVisible()
  })

  it('flags a depleted balance instead of a healthy tag when no credit is left', async () => {
    useAuthStore.getState().auth.setUser({
      id: 1,
      username: 'empty-wallet',
      role: 1,
      quota: 0,
      used_quota: 0,
      request_count: 0,
    })

    renderSummaryCards()

    expect(await screen.findByText('Credit remaining')).toBeVisible()
    expect(screen.getAllByText('Balance depleted').length).toBeGreaterThan(0)
    expect(screen.queryByText('Healthy')).not.toBeInTheDocument()
  })

  it('renders unknown usage as a dash instead of zero when the trend query fails', async () => {
    useAuthStore.getState().auth.setUser({
      id: 1,
      username: 'offline-user',
      role: 1,
      quota: 1000000,
      used_quota: 1000,
      request_count: 7,
    })
    vi.spyOn(api, 'get').mockImplementation(async (url) => {
      if (url === '/api/status') {
        return { data: { data: { display_in_currency: false } } }
      }
      if (url === '/api/data/self') {
        throw new Error('network down')
      }
      throw new Error(`Unexpected overview request: ${url}`)
    })

    renderSummaryCards()

    expect(await screen.findByText('Last 24h usage')).toBeVisible()
    expect((await screen.findAllByText('—')).length).toBeGreaterThanOrEqual(2)
    expect(screen.getByText('Healthy')).toBeVisible()
  })

  it.each([
    ['en', '1,234,567'],
    ['zh', '1,234,567'],
    ['zh-TW', '1,234,567'],
    ['ja', '1,234,567'],
    ['fr', '1 234 567'],
    ['ru', '1 234 567'],
    ['vi', '1.234.567'],
    ['xx-YY', '1,234,567'],
  ])(
    'formats the request counter with the %s locale',
    async (language, expected) => {
      useAuthStore.getState().auth.setUser({
        id: 1,
        username: 'locale-user',
        role: 1,
        quota: 1000000,
        used_quota: 1000,
        request_count: 1234567,
      })
      // A language only resolves once it has a resource bundle, mirroring the
      // production locale files.
      i18next.addResourceBundle(language, 'translation', {})
      await i18next.changeLanguage(language)

      try {
        renderSummaryCards()
        expect(await screen.findByText(expected)).toBeVisible()
      } finally {
        await i18next.changeLanguage('en')
        i18next.removeResourceBundle(language, 'translation')
      }
    }
  )
})
