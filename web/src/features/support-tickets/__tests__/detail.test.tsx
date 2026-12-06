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
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'
import { ROLE } from '@/lib/roles'
import { useAuthStore } from '@/stores/auth-store'

import {
  getAdminSupportTicket,
  getSupportTicketAssignees,
  getSupportTicketReplyTemplates,
  getUserSupportTicket,
  replyToUserSupportTicket,
  updateAdminSupportTicket,
  updateUserSupportTicketStatus,
} from '../api'
import { TicketDetailPage } from '../ticket-detail-page'
import type {
  SupportTicketDetail,
  SupportTicketMessage,
  SupportTicketStatus,
} from '../types'

vi.mock('../api', () => ({
  addAdminSupportTicketNote: vi.fn(),
  getAdminSupportTicket: vi.fn(),
  getSupportTicketAssignees: vi.fn(),
  getSupportTicketReplyTemplates: vi.fn(),
  getUserSupportTicket: vi.fn(),
  replyToAdminSupportTicket: vi.fn(),
  replyToUserSupportTicket: vi.fn(),
  updateAdminSupportTicket: vi.fn(),
  updateUserSupportTicketStatus: vi.fn(),
}))

vi.mock('@tanstack/react-router', async () => {
  const { createElement } = await import('react')
  return {
    Link: ({ children, to }: { children: React.ReactNode; to: string }) =>
      createElement('a', { href: to }, children),
  }
})

const publicMessage: SupportTicketMessage = {
  id: 1,
  ticket_id: 12,
  author_id: 7,
  author_role: 1,
  visibility: 'public',
  body: 'The request returned an error.',
  created_at: 1_765_000_000,
}

function ticketDetail(
  status: SupportTicketStatus,
  assigneeName?: string
): SupportTicketDetail {
  return {
    ticket: {
      id: 12,
      user_id: 7,
      subject: 'API request failed',
      category: 'api_usage',
      priority: 'normal',
      status,
      created_at: 1_765_000_000,
      updated_at: 1_765_000_000,
    },
    messages: [publicMessage],
    username: 'ticket-customer',
    assignee_name: assigneeName,
  }
}

function renderDetail(admin: boolean) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  render(
    <QueryClientProvider client={queryClient}>
      <TicketDetailPage ticketId={12} admin={admin} />
    </QueryClientProvider>
  )
  return queryClient
}

function setAdminUser(operate: boolean) {
  useAuthStore.getState().auth.setUser({
    id: 9,
    username: 'ticket-admin',
    role: ROLE.ADMIN,
    permissions: {
      admin_permissions: {
        support_ticket: { read: true, operate, write: false },
      },
    },
  })
}

beforeEach(() => {
  vi.mocked(getAdminSupportTicket).mockReset()
  vi.mocked(getSupportTicketAssignees).mockReset()
  vi.mocked(getSupportTicketReplyTemplates).mockReset()
  vi.mocked(getUserSupportTicket).mockReset()
  vi.mocked(replyToUserSupportTicket).mockReset()
  vi.mocked(updateAdminSupportTicket).mockReset()
  vi.mocked(updateUserSupportTicketStatus).mockReset()
  vi.mocked(getSupportTicketAssignees).mockResolvedValue({
    success: true,
    data: [{ id: 22, username: 'ticket-agent' }],
  })
  vi.mocked(getSupportTicketReplyTemplates).mockResolvedValue({
    success: true,
    data: [],
  })
  vi.mocked(updateAdminSupportTicket).mockResolvedValue({
    success: true,
    data: { ticket_id: 12 },
  })
  vi.mocked(updateUserSupportTicketStatus).mockResolvedValue({
    success: true,
    data: { ticket_id: 12, status: 'closed' },
  })
  vi.mocked(replyToUserSupportTicket).mockResolvedValue({
    success: true,
    data: { ticket_id: 12 },
  })
  useAuthStore.getState().auth.setUser({ id: 7, username: 'customer', role: 1 })
})

afterEach(() => vi.restoreAllMocks())

describe('admin ticket detail permissions', () => {
  it('shows a read-only assignee and no management or reply controls to readers', async () => {
    setAdminUser(false)
    vi.mocked(getAdminSupportTicket).mockResolvedValue({
      success: true,
      data: ticketDetail('open', 'ticket-agent'),
    })

    renderDetail(true)

    expect(
      await screen.findByRole('heading', { name: 'API request failed' })
    ).toBeVisible()
    expect(screen.getByText('ticket-agent')).toBeVisible()
    expect(screen.queryByLabelText('Message')).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Send reply' })
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'High' })
    ).not.toBeInTheDocument()
    expect(getSupportTicketAssignees).not.toHaveBeenCalled()
    expect(getSupportTicketReplyTemplates).not.toHaveBeenCalled()
  })
})

describe('admin ticket detail management', () => {
  it('binds an appeal decision and the user-visible note to step-up for this ticket', async () => {
    const user = userEvent.setup()
    setAdminUser(true)
    vi.mocked(getAdminSupportTicket).mockResolvedValue({
      success: true,
      data: {
        ...ticketDetail('open'),
        appeal: { id: 46, reason: 'Account misuse', active: true },
      },
    })
    vi.spyOn(api, 'get').mockResolvedValue({
      data: {
        success: true,
        data: {
          scope: 'admin.user.restriction',
          methods: [{ method: '2fa', available: true }],
          oauth_providers: [],
          password_encryption_enabled: false,
        },
      },
    })
    const post = vi.spyOn(api, 'post').mockImplementation(async (path) => {
      if (path === '/api/verify') {
        return {
          data: {
            success: true,
            data: {
              proof_token: 'appeal-proof',
              method: '2fa',
              scope: 'admin.user.restriction',
              expires_at: Math.floor(Date.now() / 1000) + 60,
            },
          },
        }
      }
      expect(path).toBe('/api/admin/tickets/12/appeal-decision')
      return { data: { success: true } }
    })

    renderDetail(true)
    await user.click(
      await screen.findByRole('button', { name: 'Reject appeal' })
    )
    const dialog = await screen.findByRole('alertdialog', {
      name: 'Reject appeal',
    })
    const confirm = within(dialog).getByRole('button', { name: 'Continue' })
    expect(confirm).toBeDisabled()
    await user.type(
      within(dialog).getByLabelText('Decision note'),
      '  Ban upheld.  '
    )
    await user.click(confirm)
    expect(post).not.toHaveBeenCalled()
    await user.type(
      await screen.findByLabelText('Authenticator code or backup code'),
      '123456'
    )
    await user.click(screen.getByRole('button', { name: 'Verify' }))

    await waitFor(() =>
      expect(post).toHaveBeenCalledWith(
        '/api/admin/tickets/12/appeal-decision',
        { decision: 'rejected', note: 'Ban upheld.' },
        expect.objectContaining({
          headers: { 'X-Security-Proof': 'appeal-proof' },
          singleUseAuthorization: true,
        })
      )
    )
    expect(post).toHaveBeenCalledWith(
      '/api/verify',
      expect.objectContaining({
        scope: 'admin.user.restriction',
        context: { user_id: 7, action: 'reject_appeal', reference: '12' },
      }),
      expect.anything()
    )
  })

  it('changes priority through the keyboard-accessible priority control', async () => {
    const user = userEvent.setup()
    setAdminUser(true)
    vi.mocked(getAdminSupportTicket).mockResolvedValue({
      success: true,
      data: ticketDetail('open'),
    })

    renderDetail(true)
    await screen.findByRole('heading', { name: 'API request failed' })

    const high = screen.getByRole('button', { name: 'High' })
    high.focus()
    await user.keyboard(' ')
    await waitFor(() =>
      expect(updateAdminSupportTicket).toHaveBeenCalledWith(12, {
        priority: 'high',
      })
    )
  })

  it('changes status through the keyboard-accessible status control', async () => {
    const user = userEvent.setup()
    setAdminUser(true)
    vi.mocked(getAdminSupportTicket).mockResolvedValue({
      success: true,
      data: ticketDetail('open'),
    })

    renderDetail(true)
    await screen.findByRole('heading', { name: 'API request failed' })

    const closed = screen.getByRole('button', { name: 'Closed' })
    closed.focus()
    await user.keyboard('{Enter}')
    await waitFor(() =>
      expect(updateAdminSupportTicket).toHaveBeenCalledWith(12, {
        status: 'closed',
      })
    )
  })
})

describe('customer ticket detail actions', () => {
  it.each([
    {
      status: 'open' as const,
      action: 'Close ticket',
      confirmation: 'Close ticket?',
      expected: 'closed' as const,
    },
    {
      status: 'closed' as const,
      action: 'Reopen ticket',
      confirmation: 'Reopen ticket?',
      expected: 'open' as const,
    },
  ])(
    'confirms before $action turns a $status ticket into $expected',
    async ({ status, action, confirmation, expected }) => {
      const user = userEvent.setup()
      vi.mocked(getUserSupportTicket).mockResolvedValue({
        success: true,
        data: ticketDetail(status),
      })

      renderDetail(false)
      await screen.findByRole('heading', { name: 'API request failed' })

      await user.click(screen.getByRole('button', { name: action }))
      const confirm = await screen.findByRole('alertdialog', {
        name: confirmation,
      })
      await user.click(within(confirm).getByRole('button', { name: action }))

      await waitFor(() =>
        expect(updateUserSupportTicketStatus).toHaveBeenCalledWith(12, expected)
      )
    }
  )

  it('sends a reply from the customer conversation', async () => {
    const user = userEvent.setup()
    vi.mocked(getUserSupportTicket).mockResolvedValue({
      success: true,
      data: ticketDetail('open'),
    })

    renderDetail(false)
    await screen.findByRole('heading', { name: 'API request failed' })

    await user.type(screen.getByLabelText('Message'), 'The retry worked.')
    await user.click(screen.getByRole('button', { name: 'Send reply' }))

    await waitFor(() =>
      expect(replyToUserSupportTicket).toHaveBeenCalledWith(
        12,
        'The retry worked.'
      )
    )
  })
})
