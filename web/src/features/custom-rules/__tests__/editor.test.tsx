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
  createRouter,
  RouterProvider,
} from '@tanstack/react-router'
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { api } from '@/lib/api'

import { CustomRules } from '../index'
import type { RuleState } from '../types'

const initial = (): RuleState => ({
  document: {
    policy: { version: 1, enabled: false, mode: 'monitor', rules: [] },
    layout: {},
  },
  revision: 'a'.repeat(64),
  load_error: false,
})

async function renderRules() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  const router = createRouter({
    routeTree: createRootRoute({ component: CustomRules }),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  })
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  )
  await screen.findByRole('region', { name: 'Rule blocks workspace' })
}

beforeEach(() => {
  vi.spyOn(api, 'get').mockResolvedValue({
    data: { success: true, data: initial() },
  })
  vi.spyOn(api, 'put').mockImplementation(async (_url, payload: unknown) => ({
    data: {
      success: true,
      data: {
        ...initial(),
        document: (payload as { document: RuleState['document'] }).document,
        revision: 'b'.repeat(64),
      },
    },
  }))
  vi.spyOn(SVGElement.prototype, 'getBoundingClientRect').mockReturnValue({
    x: 0,
    y: 0,
    width: 800,
    height: 600,
    top: 0,
    left: 0,
    right: 800,
    bottom: 600,
    toJSON: () => ({}),
  })
  Object.defineProperty(SVGElement.prototype, 'getBBox', {
    configurable: true,
    value: () => ({ x: 0, y: 0, width: 100, height: 30 }),
  })
  Object.defineProperty(SVGElement.prototype, 'getComputedTextLength', {
    configurable: true,
    value: () => 100,
  })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    measureText: () => ({
      width: 90,
      fontBoundingBoxAscent: 14,
      fontBoundingBoxDescent: 4,
    }),
  } as unknown as CanvasRenderingContext2D)
})
afterEach(() => vi.restoreAllMocks())

test('a template creates editable blocks and saves the observation configuration with its revision', async () => {
  const user = userEvent.setup()
  await renderRules()
  expect(screen.getByRole('combobox', { name: 'Mode' })).toHaveTextContent(
    'Observe only'
  )
  expect(screen.getByRole('combobox', { name: 'Event' })).toHaveTextContent(
    'Registration'
  )
  await user.click(
    screen.getByRole('button', { name: 'Repeated device invitation check' })
  )
  await screen.findByRole('region', { name: 'Rule blocks workspace' })
  expect(screen.getByText(/Device was used before = Yes/)).toBeInTheDocument()
  await user.click(screen.getByRole('switch', { name: 'Enable custom rules' }))
  await user.click(screen.getByRole('button', { name: 'Save Changes' }))
  await waitFor(() =>
    expect(api.put).toHaveBeenCalledWith(
      '/api/option/custom_rules',
      expect.objectContaining({
        revision: 'a'.repeat(64),
        document: expect.objectContaining({
          policy: expect.objectContaining({
            enabled: true,
            mode: 'monitor',
            rules: [
              expect.objectContaining({
                actions: [{ kind: 'deny_invitation' }],
              }),
            ],
          }),
        }),
      })
    )
  )
})

test('enforcement requires confirmation and sends no request before approval', async () => {
  const user = userEvent.setup()
  await renderRules()
  await user.click(
    screen.getByRole('button', { name: 'Block an email domain' })
  )
  await user.click(screen.getByRole('switch', { name: 'Enable custom rules' }))
  await user.click(screen.getByRole('combobox', { name: 'Mode' }))
  await user.click(screen.getByRole('option', { name: 'Enforce rules' }))
  await user.click(screen.getByRole('button', { name: 'Save Changes' }))
  expect(api.put).not.toHaveBeenCalled()
  const dialog = await screen.findByRole('alertdialog')
  await user.click(within(dialog).getByRole('button', { name: 'Continue' }))
  await waitFor(() => expect(api.put).toHaveBeenCalled())
})

test('testing a draft does not save it or publish restrictions', async () => {
  const user = userEvent.setup()
  vi.spyOn(api, 'post').mockResolvedValue({
    data: {
      success: true,
      data: {
        mode: 'monitor',
        reject: true,
        challenge: false,
        deny_invitation: false,
        added_score: 0,
        rules: [],
      },
    },
  })
  await renderRules()
  await user.click(
    screen.getByRole('button', { name: 'Block an email domain' })
  )
  await user.click(screen.getByRole('button', { name: 'Run test' }))
  await waitFor(() =>
    expect(api.post).toHaveBeenCalledWith(
      '/api/option/custom_rules/preview',
      expect.objectContaining({ scope: 'register' })
    )
  )
  expect(api.put).not.toHaveBeenCalled()
  await screen.findByText('No active rules for this event.')
  await user.click(screen.getByRole('combobox', { name: 'Event' }))
  await user.click(screen.getByRole('option', { name: 'Email verification' }))
  expect(
    screen.queryByText('No active rules for this event.')
  ).not.toBeInTheDocument()
})

test('saving prevents editing until the server has acknowledged the blocks', async () => {
  const user = userEvent.setup()
  let finish = () => {}
  vi.spyOn(api, 'put').mockImplementation(
    async (_url, payload: unknown) =>
      new Promise((resolve) => {
        finish = () =>
          resolve({
            data: {
              success: true,
              data: {
                ...initial(),
                document: (payload as { document: RuleState['document'] })
                  .document,
                revision: 'b'.repeat(64),
              },
            },
          })
      })
  )
  await renderRules()
  await user.click(
    screen.getByRole('button', { name: 'Block an email domain' })
  )
  await user.click(screen.getByRole('button', { name: 'Save Changes' }))
  expect(screen.getByRole('combobox', { name: 'Mode' })).toBeDisabled()
  expect(
    screen.getByRole('button', { name: 'Repeated device invitation check' })
  ).toBeDisabled()
  finish()
  await waitFor(() =>
    expect(screen.getByRole('combobox', { name: 'Mode' })).toBeEnabled()
  )
})

test('an obsolete revision keeps the blocks available after a failed save', async () => {
  const user = userEvent.setup()
  vi.spyOn(api, 'put').mockRejectedValue({
    response: {
      status: 409,
      data: {
        success: false,
        message: 'Rules changed elsewhere. Reload before saving.',
      },
    },
  })
  await renderRules()
  await user.click(
    screen.getByRole('button', { name: 'Block an email domain' })
  )
  await user.click(screen.getByRole('button', { name: 'Save Changes' }))
  await waitFor(() => expect(api.put).toHaveBeenCalled())
  expect(
    screen.getByRole('region', { name: 'Rule blocks workspace' })
  ).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Reload' })).toBeEnabled()
  fireEvent.click(screen.getByRole('button', { name: 'Reload' }))
  expect(await screen.findByRole('alertdialog')).toBeInTheDocument()
})
