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
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { api } from '@/lib/api'

import { InviteRewardsManagement } from '../invite-rewards-management'

const reward = {
  id: 17,
  inviter_id: 4,
  invitee_id: 8,
  status: 'qualified',
  quota: 100,
  fingerprint: 'a'.repeat(64),
  ip_prefix: '192.0.2.0/24',
  created_at: 1700000000,
}

function renderManagement() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return render(
    <QueryClientProvider client={client}>
      <InviteRewardsManagement />
    </QueryClientProvider>
  )
}
beforeEach(() => {
  vi.spyOn(api, 'get').mockImplementation(async (url) => ({
    data: {
      success: true,
      data: {
        items:
          url === '/api/user/registration_blocks'
            ? [
                {
                  id: 1,
                  kind: 'fingerprint',
                  value: 'a'.repeat(64),
                  state: 'candidate',
                  hits: 3,
                  created_at: 1700000000,
                },
              ]
            : [reward],
        total: 1,
      },
    },
  }))
  vi.spyOn(api, 'post').mockResolvedValue({ data: { success: true } })
  vi.spyOn(api, 'put').mockResolvedValue({ data: { success: true } })
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

test('search submits the inviter, status, fingerprint and subnet filters', async () => {
  const user = userEvent.setup()
  renderManagement()
  await screen.findByRole('checkbox', { name: 'Select row' })
  await user.type(screen.getByLabelText('Inviter ID'), '4')
  await user.click(screen.getByRole('combobox', { name: 'Status' }))
  await user.click(screen.getByRole('option', { name: 'Holding period' }))
  await user.type(screen.getByLabelText('Device fingerprint'), 'a'.repeat(64))
  await user.type(screen.getByLabelText('IP subnet'), '192.0.2.0/24')
  await user.click(screen.getByRole('button', { name: 'Search' }))
  await waitFor(() =>
    expect(api.get).toHaveBeenCalledWith(
      '/api/user/invite_rewards',
      expect.objectContaining({
        params: expect.objectContaining({
          inviter_id: '4',
          status: 'qualified',
          fingerprint: 'a'.repeat(64),
          ip_prefix: '192.0.2.0/24',
        }),
      })
    )
  )
})

test.each([
  ['Revoke selected rewards', 'revoke'],
  ['Ban selected invitees', 'ban'],
])('selected rows require confirmation before %s', async (label, action) => {
  const user = userEvent.setup()
  renderManagement()
  expect(screen.getByRole('button', { name: label })).toBeDisabled()
  await user.click(await screen.findByRole('checkbox', { name: 'Select row' }))
  await user.click(screen.getByRole('button', { name: label }))
  expect(api.post).not.toHaveBeenCalled()
  const dialog = await screen.findByRole('alertdialog')
  await user.click(within(dialog).getByRole('button', { name: 'Continue' }))
  await waitFor(() =>
    expect(api.post).toHaveBeenCalledWith('/api/user/invite_rewards/batch', {
      ids: [17],
      action,
    })
  )
  await waitFor(() =>
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  )
  expect(screen.getByRole('button', { name: label })).toBeDisabled()
})

test('failed batch mutation keeps the confirmation open for review', async () => {
  const user = userEvent.setup()
  vi.spyOn(api, 'post').mockResolvedValue({
    data: { success: false, message: 'Operation failed, please try again' },
  })
  renderManagement()
  await user.click(await screen.findByRole('checkbox', { name: 'Select row' }))
  await user.click(
    screen.getByRole('button', { name: 'Revoke selected rewards' })
  )
  const dialog = await screen.findByRole('alertdialog')
  await user.click(within(dialog).getByRole('button', { name: 'Continue' }))
  await waitFor(() => expect(api.post).toHaveBeenCalled())
  expect(screen.getByRole('alertdialog')).toBeInTheDocument()
})

test('blacklist candidates can be approved and new domains can be blocked', async () => {
  const user = userEvent.setup()
  renderManagement()
  await user.click(screen.getByRole('tab', { name: 'Registration blacklist' }))
  await screen.findByText('Needs review')
  const buttons = screen.getAllByRole('button', { name: 'Block' })
  await user.click(buttons[1])
  await waitFor(() =>
    expect(api.put).toHaveBeenCalledWith('/api/user/registration_blocks', {
      kind: 'fingerprint',
      value: 'a'.repeat(64),
      state: 'blocked',
    })
  )
  await user.click(screen.getByRole('combobox', { name: 'Type' }))
  await user.click(screen.getByRole('option', { name: 'Email domain' }))
  await user.type(screen.getByLabelText('Value'), 'blocked.example')
  await user.click(screen.getAllByRole('button', { name: 'Block' })[0])
  await waitFor(() =>
    expect(api.put).toHaveBeenCalledWith('/api/user/registration_blocks', {
      kind: 'email_domain',
      value: 'blocked.example',
      state: 'blocked',
    })
  )
})

test('mobile reward selection enables the same confirmed batch actions', async () => {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: query.includes('max-width'),
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }))
  )
  const user = userEvent.setup()
  renderManagement()
  await user.click(
    await screen.findByRole('checkbox', { name: 'Select row 1' })
  )
  expect(
    screen.getByRole('button', { name: 'Revoke selected rewards' })
  ).toBeEnabled()
})

test('a failed query displays a retry action and no stale reward selection', async () => {
  vi.spyOn(api, 'get').mockRejectedValue(new Error('unavailable'))
  renderManagement()
  expect(await screen.findByRole('button', { name: 'Retry' })).toBeEnabled()
  expect(
    screen.getByRole('button', { name: 'Revoke selected rewards' })
  ).toBeDisabled()
})
