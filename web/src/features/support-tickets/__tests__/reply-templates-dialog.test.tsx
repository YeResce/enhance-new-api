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
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  createSupportTicketReplyTemplate,
  deleteSupportTicketReplyTemplate,
  getSupportTicketReplyTemplates,
  updateSupportTicketReplyTemplate,
} from '../api'
import { ReplyTemplatesDialog } from '../components/reply-templates-dialog'
import type { SupportTicketReplyTemplate } from '../types'

vi.mock('../api', () => ({
  createSupportTicketReplyTemplate: vi.fn(),
  deleteSupportTicketReplyTemplate: vi.fn(),
  getSupportTicketReplyTemplates: vi.fn(),
  updateSupportTicketReplyTemplate: vi.fn(),
}))

const storedTemplate: SupportTicketReplyTemplate = {
  id: 4,
  title: 'Ask for request ID',
  body: 'Please share the request ID and approximate time.',
  created_by: 2,
  created_at: 1_765_000_000,
  updated_at: 1_765_000_000,
}

const queryClients: QueryClient[] = []

function renderDialog(onOpenChange = vi.fn()) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  queryClients.push(queryClient)
  render(
    <QueryClientProvider client={queryClient}>
      <ReplyTemplatesDialog open onOpenChange={onOpenChange} />
    </QueryClientProvider>
  )
  return { onOpenChange }
}

beforeEach(() => {
  vi.mocked(createSupportTicketReplyTemplate).mockReset()
  vi.mocked(deleteSupportTicketReplyTemplate).mockReset()
  vi.mocked(getSupportTicketReplyTemplates).mockReset()
  vi.mocked(updateSupportTicketReplyTemplate).mockReset()
  vi.mocked(getSupportTicketReplyTemplates).mockResolvedValue({
    success: true,
    data: [storedTemplate],
  })
  vi.mocked(createSupportTicketReplyTemplate).mockResolvedValue({
    success: true,
    data: { ...storedTemplate, id: 9, title: 'Refund guidance' },
  })
  vi.mocked(updateSupportTicketReplyTemplate).mockResolvedValue({
    success: true,
    data: { ...storedTemplate, title: 'Updated request ID' },
  })
  vi.mocked(deleteSupportTicketReplyTemplate).mockResolvedValue({
    success: true,
    data: { id: storedTemplate.id },
  })
})

afterEach(() => {
  cleanup()
  queryClients.splice(0).forEach((queryClient) => queryClient.clear())
})

describe('reply template dialog states', () => {
  it('shows an empty explanation when no quick replies are saved', async () => {
    vi.mocked(getSupportTicketReplyTemplates).mockResolvedValue({
      success: true,
      data: [],
    })

    renderDialog()

    expect(await screen.findByText('No quick replies saved yet.')).toBeVisible()
    expect(
      screen.queryByRole('button', { name: 'Edit' })
    ).not.toBeInTheDocument()
  })

  it('shows a retryable error when the saved quick replies fail to load', async () => {
    const user = userEvent.setup()
    vi.mocked(getSupportTicketReplyTemplates)
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ success: true, data: [storedTemplate] })

    renderDialog()

    expect(
      await screen.findByText('Unable to load quick replies')
    ).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByText(storedTemplate.title)).toBeVisible()
    expect(getSupportTicketReplyTemplates).toHaveBeenCalledTimes(2)
  })

  it('keeps the save button disabled until title and reply text are filled', async () => {
    const user = userEvent.setup()
    renderDialog()
    await screen.findByText(storedTemplate.title)

    const save = screen.getByRole('button', { name: 'Create' })
    expect(save).toBeDisabled()
    await user.type(screen.getByLabelText('Title'), '   ')
    await user.type(screen.getByLabelText('Reply text'), '   ')
    expect(save).toBeDisabled()
    await user.clear(screen.getByLabelText('Title'))
    await user.clear(screen.getByLabelText('Reply text'))
    await user.type(screen.getByLabelText('Title'), 'Refund guidance')
    await user.type(screen.getByLabelText('Reply text'), 'Tell them to wait.')
    expect(save).toBeEnabled()
  })
})

describe('reply template dialog CRUD', () => {
  it('creates a quick reply from the form and lists it afterwards', async () => {
    const user = userEvent.setup()
    vi.mocked(getSupportTicketReplyTemplates)
      .mockResolvedValueOnce({ success: true, data: [storedTemplate] })
      .mockResolvedValue({
        success: true,
        data: [
          storedTemplate,
          {
            ...storedTemplate,
            id: 9,
            title: 'Refund guidance',
            body: 'Refund requests are reviewed within three business days.',
          },
        ],
      })

    renderDialog()
    await screen.findByText(storedTemplate.title)
    await user.type(screen.getByLabelText('Title'), 'Refund guidance')
    await user.type(
      screen.getByLabelText('Reply text'),
      'Refund requests are reviewed within three business days.'
    )
    await user.click(screen.getByRole('button', { name: 'Create' }))

    await waitFor(() =>
      expect(createSupportTicketReplyTemplate).toHaveBeenCalledWith({
        title: 'Refund guidance',
        body: 'Refund requests are reviewed within three business days.',
      })
    )
    expect(await screen.findByText('Refund guidance')).toBeVisible()
    expect(screen.getByLabelText('Title')).toHaveValue('')
  })

  it('edits the selected quick reply and saves it with its id', async () => {
    const user = userEvent.setup()
    renderDialog()
    await screen.findByText(storedTemplate.title)

    await user.click(screen.getByRole('button', { name: 'Edit' }))
    expect(screen.getByLabelText('Title')).toHaveValue(storedTemplate.title)
    expect(screen.getByLabelText('Reply text')).toHaveValue(storedTemplate.body)
    await user.clear(screen.getByLabelText('Title'))
    await user.type(screen.getByLabelText('Title'), 'Updated request ID')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))

    await waitFor(() =>
      expect(updateSupportTicketReplyTemplate).toHaveBeenCalledWith(
        storedTemplate.id,
        {
          title: 'Updated request ID',
          body: storedTemplate.body,
        }
      )
    )
    expect(screen.getByLabelText('Title')).toHaveValue('')
  })

  it('deletes a quick reply only after the confirmation dialog', async () => {
    const user = userEvent.setup()
    vi.mocked(getSupportTicketReplyTemplates)
      .mockResolvedValueOnce({ success: true, data: [storedTemplate] })
      .mockResolvedValue({ success: true, data: [] })

    renderDialog()
    await screen.findByText(storedTemplate.title)
    await user.click(screen.getByRole('button', { name: 'Delete' }))

    const confirm = await screen.findByRole('alertdialog', {
      name: 'Delete quick reply?',
    })
    await user.click(within(confirm).getByRole('button', { name: 'Delete' }))

    expect(deleteSupportTicketReplyTemplate).toHaveBeenCalledWith(
      storedTemplate.id
    )
    expect(await screen.findByText('No quick replies saved yet.')).toBeVisible()
  })

  it('submits a new quick reply with the keyboard from the title field', async () => {
    const user = userEvent.setup()
    renderDialog()
    await screen.findByText(storedTemplate.title)

    await user.type(screen.getByLabelText('Title'), 'Keyboard reply')
    await user.type(
      screen.getByLabelText('Reply text'),
      'Typed without a mouse'
    )
    screen.getByLabelText('Title').focus()
    await user.keyboard('{Enter}')

    await waitFor(() =>
      expect(createSupportTicketReplyTemplate).toHaveBeenCalledWith({
        title: 'Keyboard reply',
        body: 'Typed without a mouse',
      })
    )
  })

  it('resets the editor when the dialog is closed and reopened', async () => {
    const user = userEvent.setup()
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    queryClients.push(queryClient)

    function Harness() {
      const [open, setOpen] = useState(true)
      return (
        <>
          <ReplyTemplatesDialog open={open} onOpenChange={setOpen} />
          <button type='button' onClick={() => setOpen(true)}>
            Open replies
          </button>
        </>
      )
    }

    render(
      <QueryClientProvider client={queryClient}>
        <Harness />
      </QueryClientProvider>
    )
    await screen.findByText(storedTemplate.title)

    await user.click(screen.getByRole('button', { name: 'Edit' }))
    expect(screen.getByLabelText('Title')).toHaveValue(storedTemplate.title)
    await user.keyboard('{Escape}')
    await waitFor(() =>
      expect(
        screen.queryByRole('dialog', { name: 'Quick replies' })
      ).not.toBeInTheDocument()
    )

    await user.click(screen.getByRole('button', { name: 'Open replies' }))
    const dialog = await screen.findByRole('dialog', { name: 'Quick replies' })
    expect(within(dialog).getByLabelText('Title')).toHaveValue('')
  })
})
