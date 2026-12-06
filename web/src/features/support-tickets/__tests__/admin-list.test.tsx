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
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import z from 'zod'

import { ROLE } from '@/lib/roles'
import { useAuthStore } from '@/stores/auth-store'

import { AdminSupportTickets } from '../admin-list'
import {
  getAdminSupportTickets,
  getSupportTicketAssignees,
  getSupportTicketReplyTemplates,
} from '../api'
import type { SupportTicketPage } from '../types'

vi.mock('../api', () => ({
  createSupportTicketReplyTemplate: vi.fn(),
  deleteSupportTicketReplyTemplate: vi.fn(),
  getAdminSupportTickets: vi.fn(),
  getSupportTicketAssignees: vi.fn(),
  getSupportTicketReplyTemplates: vi.fn(),
  updateSupportTicketReplyTemplate: vi.fn(),
}))

const searchSchema = z.object({
  page: z.number().optional().catch(1),
  pageSize: z.number().optional().catch(10),
  filter: z.string().optional().catch(''),
  status: z.array(z.string()).optional().catch([]),
  category: z.array(z.string()).optional().catch([]),
  priority: z.array(z.string()).optional().catch([]),
  assignee: z.array(z.string()).optional().catch([]),
})

const queryClients: QueryClient[] = []

function adminTicketPage(params: {
  p: number
  status?: string
}): SupportTicketPage {
  return {
    items: [
      {
        id: params.p,
        user_id: 7,
        username: 'ticket-customer',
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
  }
}

function setAdminUser(readOnly = false) {
  useAuthStore.getState().auth.setUser({
    id: 9,
    username: 'ticket-admin',
    role: ROLE.ADMIN,
    permissions: {
      admin_permissions: {
        support_ticket: {
          read: true,
          operate: !readOnly,
          write: !readOnly,
        },
      },
    },
  })
}

async function renderAdminList(initialUrl = '/admin/tickets?pageSize=1') {
  const rootRoute = createRootRoute()
  const authenticatedRoute = createRoute({
    getParentRoute: () => rootRoute,
    id: '_authenticated',
    component: Outlet,
  })
  const ticketsRoute = createRoute({
    getParentRoute: () => authenticatedRoute,
    path: 'admin/tickets/',
    validateSearch: searchSchema,
    component: AdminSupportTickets,
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([
      authenticatedRoute.addChildren([ticketsRoute]),
    ]),
    history: createMemoryHistory({ initialEntries: [initialUrl] }),
  })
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
  vi.mocked(getAdminSupportTickets).mockReset()
  vi.mocked(getSupportTicketAssignees).mockReset()
  vi.mocked(getSupportTicketReplyTemplates).mockReset()
  vi.mocked(getAdminSupportTickets).mockImplementation(async (params) => ({
    success: true,
    data: adminTicketPage(params),
  }))
  vi.mocked(getSupportTicketAssignees).mockResolvedValue({
    success: true,
    data: [{ id: 22, username: 'ticket-agent' }],
  })
  vi.mocked(getSupportTicketReplyTemplates).mockResolvedValue({
    success: true,
    data: [],
  })
  setAdminUser()
})

afterEach(() => {
  cleanup()
  queryClients.splice(0).forEach((queryClient) => queryClient.clear())
  useAuthStore.getState().auth.reset()
})

describe('admin ticket list states', () => {
  it('shows loading placeholders and the first page of tickets once loaded', async () => {
    let resolveTickets!: (page: SupportTicketPage) => void
    vi.mocked(getAdminSupportTickets).mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveTickets = (page) => resolve({ success: true, data: page })
        })
    )

    await renderAdminList()

    expect(
      document.querySelectorAll('[data-slot="skeleton"]').length
    ).toBeGreaterThan(0)
    expect(
      screen.queryByText('No support tickets found')
    ).not.toBeInTheDocument()

    resolveTickets(adminTicketPage({ p: 1 }))
    expect(await screen.findByText('Ticket 1')).toBeInTheDocument()
    expect(screen.getByText('ticket-customer')).toBeInTheDocument()
  })

  it('shows an empty state when no customers have opened a ticket', async () => {
    vi.mocked(getAdminSupportTickets).mockResolvedValue({
      success: true,
      data: { items: [], total: 0 },
    })

    await renderAdminList()

    expect(await screen.findByText('No support tickets found')).toBeVisible()
    expect(
      screen.getByText('Tickets from customers will appear here.')
    ).toBeVisible()
  })

  it('retries the request after the customer ticket list fails to load', async () => {
    const user = userEvent.setup()
    vi.mocked(getAdminSupportTickets)
      .mockRejectedValueOnce(new Error('offline'))
      .mockImplementation(async (params) => ({
        success: true,
        data: adminTicketPage(params),
      }))

    await renderAdminList()

    expect(await screen.findByText('Unable to load tickets')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByText('Ticket 1')).toBeInTheDocument()
    expect(getAdminSupportTickets).toHaveBeenCalledTimes(2)
  })
})

describe('admin ticket list filters and pagination', () => {
  it('filters by the selected assignee and returns to the first page', async () => {
    const user = userEvent.setup()
    await renderAdminList('/admin/tickets?page=2&pageSize=1')
    expect(await screen.findByText('Ticket 2')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Assignee' }))
    await user.click(
      await screen.findByRole('option', { name: 'ticket-agent' })
    )

    await waitFor(() =>
      expect(getAdminSupportTickets).toHaveBeenLastCalledWith(
        expect.objectContaining({ p: 1, assignee_id: '22' })
      )
    )
  })

  it('filters by status through the faceted filter', async () => {
    const user = userEvent.setup()
    await renderAdminList()

    await user.click(screen.getByRole('button', { name: 'Status' }))
    await user.click(await screen.findByRole('option', { name: 'Open' }))

    await waitFor(() =>
      expect(getAdminSupportTickets).toHaveBeenLastCalledWith(
        expect.objectContaining({ status: 'open' })
      )
    )
  })

  it('searches customers, subjects, and message text from the toolbar', async () => {
    const user = userEvent.setup()
    await renderAdminList()
    expect(await screen.findByText('Ticket 1')).toBeInTheDocument()

    await user.type(
      screen.getByPlaceholderText('Filter by subject, message, or customer...'),
      'refund'
    )

    await waitFor(() =>
      expect(getAdminSupportTickets).toHaveBeenLastCalledWith(
        expect.objectContaining({ keyword: 'refund', p: 1 })
      )
    )
  })

  it('requests the next page from keyboard-accessible pagination', async () => {
    const user = userEvent.setup()
    await renderAdminList()
    expect(await screen.findByText('Ticket 1')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Go to next page' }))

    await waitFor(() =>
      expect(getAdminSupportTickets).toHaveBeenLastCalledWith(
        expect.objectContaining({ p: 2, page_size: 1 })
      )
    )
    expect(await screen.findByText('Ticket 2')).toBeInTheDocument()
  })
})

describe('admin ticket list permissions', () => {
  it('hides quick reply management from readers without write permission', async () => {
    setAdminUser(true)
    await renderAdminList()

    expect(await screen.findByText('Ticket 1')).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Quick replies' })
    ).not.toBeInTheDocument()
  })

  it('opens the shared quick reply manager through its keyboard-reachable button', async () => {
    const user = userEvent.setup()
    await renderAdminList()

    const manage = await screen.findByRole('button', { name: 'Quick replies' })
    manage.focus()
    await user.keyboard('{Enter}')

    expect(
      await screen.findByRole('dialog', { name: 'Quick replies' })
    ).toBeVisible()
  })
})
