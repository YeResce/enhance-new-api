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
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router'
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import z from 'zod'

import { getUserSupportTickets } from '../api'
import { SupportTickets } from '../index'
import type { SupportTicketPage } from '../types'

vi.mock('../api', () => ({
  getUserSupportTickets: vi.fn(),
  createSupportTicket: vi.fn(),
}))

const searchSchema = z.object({
  page: z.number().optional().catch(1),
  pageSize: z.number().optional().catch(20),
  filter: z.string().optional().catch(''),
  status: z.array(z.string()).optional().catch([]),
  category: z.array(z.string()).optional().catch([]),
  priority: z.array(z.string()).optional().catch([]),
})

const queryClients: QueryClient[] = []

function ticketPage(page: number): SupportTicketPage {
  return {
    items: [
      {
        id: page,
        user_id: 7,
        subject: `Ticket ${page}`,
        category: 'api_usage',
        priority: 'normal',
        status: 'open',
        created_at: 1_765_000_000,
        updated_at: 1_765_000_000,
        unread: false,
      },
    ],
    total: 3,
  }
}

function createTicketsRouter(initialUrl: string) {
  const rootRoute = createRootRoute()
  const authenticatedRoute = createRoute({
    getParentRoute: () => rootRoute,
    id: '_authenticated',
    component: Outlet,
  })
  const ticketsRoute = createRoute({
    getParentRoute: () => authenticatedRoute,
    path: 'tickets/',
    validateSearch: searchSchema,
    component: SupportTickets,
  })
  const routeTree = rootRoute.addChildren([
    authenticatedRoute.addChildren([ticketsRoute]),
  ])

  return createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: [initialUrl] }),
  })
}

async function renderTicketList(
  initialUrl = '/tickets?pageSize=1',
  implementation?: typeof getUserSupportTickets
) {
  if (implementation) {
    vi.mocked(getUserSupportTickets).mockImplementation(implementation)
  } else {
    vi.mocked(getUserSupportTickets).mockImplementation(async (params) => ({
      success: true,
      data: {
        items: [
          {
            id: params.p,
            user_id: 7,
            subject: `Ticket ${params.p}`,
            category: 'api_usage',
            priority: 'normal',
            status: (params.status ?? 'open') as 'open',
            created_at: 1_765_000_000,
            updated_at: 1_765_000_000,
            unread: false,
          },
        ],
        total: 3,
      },
    }))
  }

  const router = createTicketsRouter(initialUrl)
  await router.load()
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  queryClients.push(queryClient)

  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  )

  return router
}

beforeEach(() => {
  vi.mocked(getUserSupportTickets).mockReset()
})

afterEach(() => {
  cleanup()
  queryClients.splice(0).forEach((queryClient) => queryClient.clear())
})

it('requests the next ticket page after keyboard-accessible pagination', async () => {
  const user = userEvent.setup()
  await renderTicketList()

  expect(await screen.findByText('Ticket 1')).toBeInTheDocument()
  const nextPage = screen.getByRole('button', { name: 'Go to next page' })
  nextPage.focus()
  await user.keyboard('{Enter}')

  await waitFor(() =>
    expect(getUserSupportTickets).toHaveBeenLastCalledWith(
      expect.objectContaining({ p: 2, page_size: 1 })
    )
  )
  expect(await screen.findByText('Ticket 2')).toBeInTheDocument()
})

it('applies a status filter and resets pagination to the first page', async () => {
  const user = userEvent.setup()
  await renderTicketList('/tickets?page=2&pageSize=1')

  expect(await screen.findByText('Ticket 2')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Status' }))
  await user.click(await screen.findByRole('option', { name: 'Open' }))

  await waitFor(() =>
    expect(getUserSupportTickets).toHaveBeenLastCalledWith(
      expect.objectContaining({ p: 1, page_size: 1, status: 'open' })
    )
  )
  expect(await screen.findByText('Ticket 1')).toBeInTheDocument()
})

it('shows loading placeholders while the first ticket page is pending', async () => {
  let resolveTickets!: (
    response: Awaited<ReturnType<typeof getUserSupportTickets>>
  ) => void
  await renderTicketList(
    '/tickets?pageSize=1',
    () =>
      new Promise((resolve) => {
        resolveTickets = resolve
      })
  )

  expect(
    document.querySelectorAll('[data-slot="skeleton"]').length
  ).toBeGreaterThan(0)
  expect(screen.queryByText('No support tickets yet')).not.toBeInTheDocument()

  resolveTickets({ success: true, data: ticketPage(1) })
  expect(await screen.findByText('Ticket 1')).toBeInTheDocument()
})

it('offers ticket creation from the empty list state', async () => {
  const user = userEvent.setup()
  await renderTicketList('/tickets?pageSize=1', async () => ({
    success: true,
    data: { items: [], total: 0 },
  }))

  expect(await screen.findByText('No support tickets yet')).toBeVisible()
  const emptyAction = within(screen.getByRole('table')).getByRole('button', {
    name: 'Create ticket',
  })
  await user.click(emptyAction)

  expect(
    await screen.findByRole('dialog', { name: 'Create a support ticket' })
  ).toBeVisible()
})

it('retries the first page after the ticket list request fails', async () => {
  const user = userEvent.setup()
  const implementation = vi.fn<typeof getUserSupportTickets>()
  implementation
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValue({ success: true, data: ticketPage(1) })
  await renderTicketList('/tickets?pageSize=1', implementation)

  expect(await screen.findByText('Unable to load tickets')).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Retry' }))
  expect(await screen.findByText('Ticket 1')).toBeInTheDocument()
  expect(implementation).toHaveBeenCalledTimes(2)
})

it('offers the retry action from the mobile error state', async () => {
  const user = userEvent.setup()
  const originalMatchMedia = window.matchMedia
  vi.spyOn(window, 'matchMedia').mockImplementation((query) => ({
    ...originalMatchMedia(query),
    matches: query === '(max-width: 640px)',
  }))
  const implementation = vi.fn<typeof getUserSupportTickets>()
  implementation
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValue({ success: true, data: ticketPage(1) })
  await renderTicketList('/tickets?pageSize=1', implementation)

  expect(await screen.findByText('Unable to load tickets')).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Retry' }))
  expect(await screen.findByText('Ticket 1')).toBeInTheDocument()
  expect(implementation).toHaveBeenCalledTimes(2)
})
