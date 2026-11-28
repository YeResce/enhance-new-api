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
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'

import { PerformanceHealthPanel } from '../performance-health-panel'
import { UptimePanel } from '../uptime-panel'

let client: QueryClient

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  vi.spyOn(api, 'get').mockImplementation(async (url) => {
    if (url === '/api/data/perf-metrics/summary') {
      return {
        data: {
          success: true,
          data: {
            summary: { success_rate: 99.5, avg_latency_ms: 120, avg_tps: 3.2 },
            models: [{ model_name: 'gpt-4o', success_rate: 99 }],
          },
        },
      }
    }
    if (url === '/api/uptime/status') {
      return {
        data: {
          success: true,
          data: [
            {
              categoryName: 'Core',
              monitors: [{ name: 'api-gateway', status: 1, uptime: 0.99994 }],
            },
          ],
        },
      }
    }
    throw new Error(`Unexpected panel request: ${url}`)
  })
})

afterEach(() => {
  cleanup()
  client.clear()
  vi.restoreAllMocks()
})

function renderPanel(children: React.ReactNode) {
  return render(
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  )
}

describe('overview panel error and empty states', () => {
  it('the performance panel shows an error with retry, then recovers', async () => {
    const user = userEvent.setup()
    vi.spyOn(api, 'get').mockRejectedValueOnce(new Error('network down'))
    renderPanel(<PerformanceHealthPanel />)

    expect(
      await screen.findByText('Failed to load performance health')
    ).toBeVisible()

    await user.click(screen.getByRole('button', { name: 'Retry' }))

    expect(await screen.findByText('Success rate')).toBeVisible()
    expect(screen.getByText('99.50%')).toBeVisible()
    expect(
      screen.queryByText('Failed to load performance health')
    ).not.toBeInTheDocument()
  })

  it('the uptime panel distinguishes a failure from an unconfigured monitor', async () => {
    vi.spyOn(api, 'get').mockRejectedValueOnce(new Error('network down'))
    renderPanel(<UptimePanel />)

    expect(
      await screen.findByText(
        'Monitor availability cannot be checked right now.'
      )
    ).toBeVisible()
    expect(
      screen.queryByText('No uptime monitoring configured')
    ).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Retry' })).toBeEnabled()
  })

  it('the uptime panel shows the empty message only when nothing is configured', async () => {
    vi.spyOn(api, 'get').mockImplementation(async (url) => {
      if (url === '/api/uptime/status') {
        return { data: { success: true, data: [] } }
      }
      throw new Error(`Unexpected panel request: ${url}`)
    })
    renderPanel(<UptimePanel />)

    expect(
      await screen.findByText('No uptime monitoring configured')
    ).toBeVisible()
    expect(
      screen.queryByRole('button', { name: 'Retry' })
    ).not.toBeInTheDocument()
  })

  it('the uptime panel renders monitors with theme tokens and a percent uptime', async () => {
    renderPanel(<UptimePanel />)

    expect(await screen.findByText('api-gateway')).toBeVisible()
    expect(screen.getByText('99.99%')).toBeVisible()
    const refresh = screen.getByRole('button', { name: 'Refresh' })
    expect(refresh).toBeEnabled()
  })
})
