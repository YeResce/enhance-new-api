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
import { beforeEach, expect, it, vi } from 'vitest'

import { useAuthStore } from '@/stores/auth-store'

import {
  addAdminSupportTicketNote,
  createSupportTicket,
  getAdminSupportTicket,
  getSupportTicketAssignees,
  getSupportTicketReplyTemplates,
  getUserSupportTicket,
  replyToAdminSupportTicket,
  replyToUserSupportTicket,
  updateAdminSupportTicket,
} from '../api'
import { CreateTicketDialog } from '../components/create-ticket-dialog'
import { TicketConversation } from '../components/ticket-conversation'
import { TicketDetailPage } from '../ticket-detail-page'
import type {
  SupportTicketDetail,
  SupportTicketMessage,
  SupportTicketReplyTemplate,
} from '../types'

vi.mock('../api', () => ({
  addAdminSupportTicketNote: vi.fn(),
  createSupportTicket: vi.fn(),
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

function renderWithQueryClient(element: React.ReactNode) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return render(
    <QueryClientProvider client={queryClient}>{element}</QueryClientProvider>
  )
}

const publicMessage: SupportTicketMessage = {
  id: 1,
  ticket_id: 12,
  author_id: 7,
  author_role: 1,
  visibility: 'public',
  body: 'Please include the request ID.',
  created_at: 1_765_000_000,
}

const internalMessage: SupportTicketMessage = {
  id: 2,
  ticket_id: 12,
  author_id: 9,
  author_role: 10,
  visibility: 'internal',
  body: 'The customer cannot see this note.',
  created_at: 1_765_000_100,
}

beforeEach(() => {
  vi.mocked(addAdminSupportTicketNote).mockReset()
  vi.mocked(getAdminSupportTicket).mockReset()
  vi.mocked(getSupportTicketAssignees).mockReset()
  vi.mocked(getSupportTicketReplyTemplates).mockReset()
  vi.mocked(getUserSupportTicket).mockReset()
  vi.mocked(replyToAdminSupportTicket).mockReset()
  vi.mocked(replyToUserSupportTicket).mockReset()
  vi.mocked(updateAdminSupportTicket).mockReset()
  useAuthStore.getState().auth.setUser(null)
  vi.mocked(createSupportTicket).mockResolvedValue({
    success: true,
    data: {
      id: 12,
      user_id: 7,
      subject: 'API request failed',
      category: 'api_usage',
      priority: 'normal',
      status: 'open',
      created_at: 1_765_000_000,
      updated_at: 1_765_000_000,
    },
  })
})

it('creates a ticket from the user form and closes after success', async () => {
  const user = userEvent.setup()
  const onOpenChange = vi.fn()
  renderWithQueryClient(<CreateTicketDialog open onOpenChange={onOpenChange} />)

  await user.type(screen.getByLabelText('Subject'), '  API request failed  ')
  await user.type(
    screen.getByLabelText('Description'),
    '  The request returned an error.  '
  )
  await user.click(screen.getByRole('button', { name: 'Create ticket' }))

  await waitFor(() =>
    expect(createSupportTicket).toHaveBeenCalledWith({
      subject: 'API request failed',
      category: 'account',
      priority: 'normal',
      body: 'The request returned an error.',
    })
  )
  expect(onOpenChange).toHaveBeenCalledWith(false)
})

it('lets a customer reply to the public conversation', async () => {
  const user = userEvent.setup()
  const onSend = vi.fn().mockResolvedValue(true)
  renderWithQueryClient(
    <TicketConversation
      messages={[publicMessage]}
      customerId={7}
      admin={false}
      canReply
      closed={false}
      language='en'
      sending={false}
      onSend={onSend}
    />
  )

  await user.type(
    screen.getByLabelText('Message'),
    '  I have the request ID.  '
  )
  await user.tab()
  expect(screen.getByRole('button', { name: 'Send reply' })).toHaveFocus()
  await user.keyboard('{Enter}')

  expect(onSend).toHaveBeenCalledWith('I have the request ID.', false)
  expect(screen.getByLabelText('Message')).toHaveValue('')
})

it('allows an administrator to use a quick reply as an internal note', async () => {
  const user = userEvent.setup()
  const onSend = vi.fn().mockResolvedValue(true)
  const template: SupportTicketReplyTemplate = {
    id: 4,
    title: 'Ask for request ID',
    body: 'Please share the request ID and approximate time.',
    created_by: 2,
    created_at: 1_765_000_000,
    updated_at: 1_765_000_000,
  }
  renderWithQueryClient(
    <TicketConversation
      messages={[publicMessage]}
      customerId={7}
      admin
      canReply
      closed={false}
      language='en'
      templates={[template]}
      sending={false}
      onSend={onSend}
    />
  )

  await user.click(screen.getByRole('combobox', { name: 'Quick reply' }))
  await user.click(await screen.findByRole('option', { name: template.title }))
  await user.click(screen.getByRole('button', { name: 'Internal note' }))
  expect(screen.getByRole('note')).toHaveTextContent(
    'Only administrators can see internal notes.'
  )
  await user.click(screen.getByRole('button', { name: 'Add internal note' }))

  expect(onSend).toHaveBeenCalledWith(template.body, true)
})

it('lets an administrator assign a ticket and send a public reply', async () => {
  const user = userEvent.setup()
  const detail: SupportTicketDetail = {
    ticket: {
      id: 12,
      user_id: 7,
      subject: 'API request failed',
      category: 'api_usage',
      priority: 'normal',
      status: 'open',
      created_at: 1_765_000_000,
      updated_at: 1_765_000_000,
    },
    messages: [
      publicMessage,
      {
        ...publicMessage,
        id: 2,
        author_id: 9,
        visibility: 'internal',
        body: 'The customer cannot see this note.',
      },
    ],
    username: 'ticket-customer',
  }
  vi.mocked(getAdminSupportTicket).mockResolvedValue({
    success: true,
    data: detail,
  })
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
  vi.mocked(replyToAdminSupportTicket).mockResolvedValue({
    success: true,
    data: { ticket_id: 12 },
  })
  useAuthStore.getState().auth.setUser({
    id: 9,
    username: 'ticket-admin',
    role: 10,
    permissions: {
      admin_permissions: {
        support_ticket: { read: true, operate: true, write: true },
      },
    },
  })

  renderWithQueryClient(<TicketDetailPage ticketId={12} admin />)

  expect(
    await screen.findByRole('article', { name: 'Internal note' })
  ).toHaveTextContent('The customer cannot see this note.')
  await user.click(screen.getByRole('combobox', { name: 'Assignee' }))
  await user.click(await screen.findByRole('option', { name: 'ticket-agent' }))
  await waitFor(() =>
    expect(updateAdminSupportTicket).toHaveBeenCalledWith(12, {
      assignee_id: 22,
    })
  )

  await user.type(screen.getByLabelText('Message'), 'Please retry the request.')
  await user.click(screen.getByRole('button', { name: 'Send reply' }))
  await waitFor(() =>
    expect(replyToAdminSupportTicket).toHaveBeenCalledWith(
      12,
      'Please retry the request.'
    )
  )
})

it('shows an empty conversation when a ticket has no replies', () => {
  renderWithQueryClient(
    <TicketConversation
      messages={[]}
      customerId={7}
      admin={false}
      canReply={false}
      closed={false}
      language='en'
      sending={false}
      onSend={vi.fn()}
    />
  )

  expect(screen.getByText('No replies yet.')).toBeInTheDocument()
})

it('announces while the ticket details are loading', async () => {
  const detail: SupportTicketDetail = {
    ticket: {
      id: 12,
      user_id: 7,
      subject: 'API request failed',
      category: 'api_usage',
      priority: 'normal',
      status: 'open',
      created_at: 1_765_000_000,
      updated_at: 1_765_000_000,
    },
    messages: [publicMessage],
  }
  let resolveTicket!: (
    response: Awaited<ReturnType<typeof getUserSupportTicket>>
  ) => void
  vi.mocked(getUserSupportTicket).mockImplementation(
    () => new Promise((resolve) => (resolveTicket = resolve))
  )

  renderWithQueryClient(<TicketDetailPage ticketId={12} admin={false} />)

  expect(screen.getByRole('status', { name: 'Loading...' })).toBeInTheDocument()
  resolveTicket({ success: true, data: detail })
  expect(await screen.findByText('API request failed')).toBeInTheDocument()
})

it('shows a retryable error after the user ticket request fails', async () => {
  const user = userEvent.setup()
  const detail: SupportTicketDetail = {
    ticket: {
      id: 12,
      user_id: 7,
      subject: 'API request failed',
      category: 'api_usage',
      priority: 'normal',
      status: 'open',
      created_at: 1_765_000_000,
      updated_at: 1_765_000_000,
    },
    messages: [publicMessage],
  }
  vi.mocked(getUserSupportTicket)
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({ success: true, data: detail })

  renderWithQueryClient(<TicketDetailPage ticketId={12} admin={false} />)

  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Unable to load ticket'
  )
  const retry = screen.getByRole('button', { name: 'Retry' })
  retry.focus()
  await user.keyboard('{Enter}')
  expect(await screen.findByText('API request failed')).toBeInTheDocument()
  expect(getUserSupportTicket).toHaveBeenCalledTimes(2)
})

it('labels public replies and internal notes apart in the conversation', () => {
  renderWithQueryClient(
    <TicketConversation
      messages={[publicMessage, internalMessage]}
      customerId={7}
      admin
      canReply={false}
      closed={false}
      language='en'
      sending={false}
      onSend={vi.fn()}
    />
  )

  const publicArticle = screen.getByRole('article', { name: 'Public reply' })
  const noteArticle = screen.getByRole('article', { name: 'Internal note' })
  expect(publicArticle).toHaveTextContent(publicMessage.body)
  expect(noteArticle).toHaveTextContent(internalMessage.body)
  expect(within(noteArticle).getByText('Internal note')).toBeVisible()
  expect(
    within(publicArticle).queryByText('Internal note')
  ).not.toBeInTheDocument()
})

it('does not offer the internal note mode to customers', () => {
  renderWithQueryClient(
    <TicketConversation
      messages={[publicMessage]}
      customerId={7}
      admin={false}
      canReply
      closed={false}
      language='en'
      sending={false}
      onSend={vi.fn()}
    />
  )

  expect(
    screen.queryByRole('button', { name: 'Internal note' })
  ).not.toBeInTheDocument()
  expect(screen.getByLabelText('Message')).toBeInTheDocument()
})

it('keeps the send action disabled until the message has visible content', async () => {
  const user = userEvent.setup()
  renderWithQueryClient(
    <TicketConversation
      messages={[publicMessage]}
      customerId={7}
      admin={false}
      canReply
      closed={false}
      language='en'
      sending={false}
      onSend={vi.fn()}
    />
  )

  const send = screen.getByRole('button', { name: 'Send reply' })
  expect(send).toBeDisabled()
  await user.type(screen.getByLabelText('Message'), '   ')
  expect(send).toBeDisabled()
  await user.type(screen.getByLabelText('Message'), 'hello')
  expect(send).toBeEnabled()
})

it('disables the composer of a closed ticket and explains how to reopen it', () => {
  renderWithQueryClient(
    <TicketConversation
      messages={[publicMessage]}
      customerId={7}
      admin={false}
      canReply
      closed
      language='en'
      sending={false}
      onSend={vi.fn()}
    />
  )

  expect(
    screen.getByText(
      'This ticket is closed. Reopen it to continue the conversation.'
    )
  ).toBeVisible()
  expect(screen.getByLabelText('Message')).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Send reply' })).toBeDisabled()
})

it('still lets an administrator reply on a closed ticket', async () => {
  const user = userEvent.setup()
  const onSend = vi.fn().mockResolvedValue(true)
  renderWithQueryClient(
    <TicketConversation
      messages={[publicMessage]}
      customerId={7}
      admin
      canReply
      closed
      language='en'
      sending={false}
      onSend={onSend}
    />
  )

  await user.type(screen.getByLabelText('Message'), 'Reopening this for you.')
  expect(screen.getByRole('button', { name: 'Send reply' })).toBeEnabled()
  await user.click(screen.getByRole('button', { name: 'Send reply' }))
  expect(onSend).toHaveBeenCalledWith('Reopening this for you.', false)
})

it('selects a quick reply with the keyboard and fills the reply text', async () => {
  const user = userEvent.setup()
  const template: SupportTicketReplyTemplate = {
    id: 4,
    title: 'Ask for request ID',
    body: 'Please share the request ID and approximate time.',
    created_by: 2,
    created_at: 1_765_000_000,
    updated_at: 1_765_000_000,
  }
  renderWithQueryClient(
    <TicketConversation
      messages={[publicMessage]}
      customerId={7}
      admin
      canReply
      closed={false}
      language='en'
      templates={[template]}
      sending={false}
      onSend={vi.fn()}
    />
  )

  const quickReply = screen.getByRole('combobox', { name: 'Quick reply' })
  quickReply.focus()
  await user.keyboard('{Enter}')
  expect(
    await screen.findByRole('option', { name: template.title })
  ).toBeVisible()
  await user.keyboard('{ArrowDown}{Enter}')

  expect(screen.getByLabelText('Message')).toHaveValue(template.body)
})

it('switches to an internal note with the keyboard and returns to public replies after sending', async () => {
  const user = userEvent.setup()
  const onSend = vi.fn().mockResolvedValue(true)
  renderWithQueryClient(
    <TicketConversation
      messages={[publicMessage]}
      customerId={7}
      admin
      canReply
      closed={false}
      language='en'
      sending={false}
      onSend={onSend}
    />
  )

  const publicToggle = screen.getByRole('button', { name: 'Public reply' })
  expect(publicToggle).toHaveAttribute('aria-pressed', 'true')
  publicToggle.focus()
  await user.keyboard('{ArrowRight}')
  const noteToggle = screen.getByRole('button', { name: 'Internal note' })
  expect(noteToggle).toHaveFocus()
  await user.keyboard(' ')
  expect(noteToggle).toHaveAttribute('aria-pressed', 'true')
  expect(screen.getByRole('note')).toHaveTextContent(
    'Only administrators can see internal notes.'
  )

  await user.type(
    screen.getByLabelText('Internal note'),
    'Checking with billing.'
  )
  await user.keyboard('{Tab}')
  const submit = screen.getByRole('button', { name: 'Add internal note' })
  expect(submit).toHaveFocus()
  await user.keyboard('{Enter}')

  await waitFor(() =>
    expect(onSend).toHaveBeenCalledWith('Checking with billing.', true)
  )
  await waitFor(() =>
    expect(
      screen.getByRole('button', { name: 'Public reply' })
    ).toHaveAttribute('aria-pressed', 'true')
  )
  expect(screen.getByLabelText('Message')).toHaveValue('')
})
