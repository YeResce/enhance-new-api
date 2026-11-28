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
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'
import { useAuthStore } from '@/stores/auth-store'

import { UsageTrendChart } from '../usage-trend-chart'

let client: QueryClient
let quotaRows: Array<{ created_at: number; quota: number; count: number }>

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  quotaRows = []
  useAuthStore.getState().auth.setUser({
    id: 1,
    username: 'trend-user',
    role: 1,
    quota: 5000000,
    used_quota: 0,
    request_count: 5,
  })
  vi.spyOn(api, 'get').mockImplementation(async (url) => {
    if (url === '/api/data/self') {
      return { data: { success: true, data: quotaRows } }
    }
    throw new Error(`Unexpected trend request: ${url}`)
  })
})

afterEach(() => {
  cleanup()
  client.clear()
  useAuthStore.setState(useAuthStore.getInitialState(), true)
})

function renderChart() {
  return render(
    <QueryClientProvider client={client}>
      <UsageTrendChart />
    </QueryClientProvider>
  )
}

/** The chart card is the section that owns the "Usage trend" heading. */
function getChartCard(): HTMLElement {
  const heading = screen.getByRole('heading', { name: 'Usage trend' })
  const card = heading.closest('section')
  if (!card) throw new Error('Usage trend card not found')
  return card
}

describe('overview usage trend chart', () => {
  it('reports an empty window when no usage was recorded in the last 24 hours', async () => {
    renderChart()

    expect(
      await screen.findByText('No usage in the last 24 hours')
    ).toBeVisible()
  })

  it('shows an inline error with retry when the usage query fails, then recovers', async () => {
    const user = userEvent.setup()
    vi.spyOn(api, 'get').mockRejectedValueOnce(new Error('network down'))
    renderChart()

    expect(await screen.findByText('Failed to load usage trend')).toBeVisible()
    expect(
      screen.queryByText('No usage in the last 24 hours')
    ).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Retry' }))

    expect(
      await screen.findByText('No usage in the last 24 hours')
    ).toBeVisible()
    expect(
      screen.queryByText('Failed to load usage trend')
    ).not.toBeInTheDocument()
  })

  it('switches the headline between consumption and request counts', async () => {
    const user = userEvent.setup()
    const nowSeconds = Math.floor(Date.now() / 1000)
    quotaRows = [
      { created_at: nowSeconds - 3600, quota: 120000, count: 5 },
      { created_at: nowSeconds - 120, quota: 30000, count: 2 },
    ]

    renderChart()

    const card = getChartCard()
    const consumption = within(card).getByRole('button', {
      name: 'Consumption',
    })
    const requests = within(card).getByRole('button', { name: 'Requests' })

    expect(consumption).toHaveAttribute('aria-pressed', 'true')
    expect(requests).toHaveAttribute('aria-pressed', 'false')
    expect(
      screen.queryByText('No usage in the last 24 hours')
    ).not.toBeInTheDocument()

    await user.click(requests)

    expect(requests).toHaveAttribute('aria-pressed', 'true')
    expect(consumption).toHaveAttribute('aria-pressed', 'false')
    // Two rows of 5 + 2 requests fold into a single window total.
    expect(within(getChartCard()).getByText('7')).toBeVisible()
  })
})
