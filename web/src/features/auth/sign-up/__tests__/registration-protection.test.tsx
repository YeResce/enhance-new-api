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
import { webcrypto } from 'node:crypto'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { api } from '@/lib/api'
import { STATUS_QUERY_KEY } from '@/lib/status-query'

import { SignUpForm } from '../components/sign-up-form'

const status = {
  email_verification: true,
  registration_fingerprint: true,
  registration_honeypot: true,
  turnstile_check: false,
  turnstile_site_key: 'site-key',
  oauth_register_enabled: false,
}

let activeStatus: Record<string, unknown> = status

async function renderRegistration(overrides: Record<string, unknown> = {}) {
  activeStatus = { ...status, ...overrides }
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  client.setQueryData(STATUS_QUERY_KEY, activeStatus)
  const router = createRouter({
    routeTree: createRootRoute({ component: SignUpForm }),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  })
  const view = render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  )
  await screen.findByRole('button', { name: 'Create account' })
  return view
}

async function acceptLegalConsent(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('checkbox'))
}

beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal('crypto', webcrypto)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  vi.spyOn(api, 'get').mockImplementation(async (url) => ({
    data: { success: true, data: url === '/api/status' ? activeStatus : {} },
  }))
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  delete window.turnstile
  localStorage.clear()
})

test('sending a verification email includes a digest and an inaccessible honeypot', async () => {
  const user = userEvent.setup()
  const view = await renderRegistration()
  const honeypot = view.container.querySelector<HTMLInputElement>(
    'input[name="contact_note"]'
  )
  if (!honeypot) throw new Error('Honeypot is missing')
  expect(honeypot).toHaveAttribute('autocomplete', 'off')
  expect(honeypot).toHaveAttribute('tabindex', '-1')
  expect(honeypot.closest('[aria-hidden="true"]')).toBeInTheDocument()
  await user.type(
    screen.getByRole('textbox', { name: 'Email (required for verification)' }),
    'guest@example.com'
  )
  await user.click(screen.getByRole('button', { name: /Send code/ }))
  await waitFor(() =>
    expect(api.get).toHaveBeenCalledWith(
      '/api/verification',
      expect.objectContaining({
        params: expect.objectContaining({
          email: 'guest@example.com',
          device_fingerprint: expect.stringMatching(/^[0-9a-f]{64}$/),
          contact_note: '',
        }),
      })
    )
  )
})

test('a server challenge displays Turnstile when the global check is off and expiry clears the token', async () => {
  const user = userEvent.setup()
  let options: Record<string, unknown> = {}
  window.turnstile = {
    render: vi.fn((_element, value) => {
      options = value
      return 'widget'
    }),
    remove: vi.fn(),
  }
  vi.spyOn(api, 'get').mockImplementation(async (url) => ({
    data:
      url === '/api/verification'
        ? {
            success: false,
            code: 'REGISTRATION_CHALLENGE_REQUIRED',
            message: 'Please complete the security check',
          }
        : { success: true, data: status },
  }))
  await renderRegistration()
  await acceptLegalConsent(user)
  await user.type(
    screen.getByRole('textbox', { name: 'Email (required for verification)' }),
    'guest@example.com'
  )
  await user.click(screen.getByRole('button', { name: /Send code/ }))
  await waitFor(() => expect(window.turnstile?.render).toHaveBeenCalled())
  expect(screen.getByRole('button', { name: 'Create account' })).toBeDisabled()
  fireEvent.click(document.body)
  ;(options.callback as (token: string) => void)('verified-token')
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Create account' })).toBeEnabled()
  )
  ;(options['expired-callback'] as () => void)()
  await waitFor(() =>
    expect(
      screen.getByRole('button', { name: 'Create account' })
    ).toBeDisabled()
  )
})

test('registration posts the same browser digest and carries honeypot content to the server', async () => {
  const user = userEvent.setup()
  vi.spyOn(api, 'post').mockResolvedValue({
    data: {
      success: false,
      message: 'Registration failed, please try again later',
    },
  })
  const view = await renderRegistration()
  await acceptLegalConsent(user)
  await user.type(screen.getByRole('textbox', { name: 'Username' }), 'guest')
  const passwords = view.container.querySelectorAll<HTMLInputElement>(
    'input[type="password"]'
  )
  await user.type(passwords[0], 'Example-password-2026!')
  await user.type(passwords[1], 'Example-password-2026!')
  await user.type(
    screen.getByRole('textbox', { name: 'Email (required for verification)' }),
    'guest@example.com'
  )
  await user.type(screen.getByPlaceholderText('Verification code'), '123456')
  const honeypot = view.container.querySelector<HTMLInputElement>(
    'input[name="contact_note"]'
  )
  if (!honeypot) throw new Error('Honeypot is missing')
  fireEvent.change(honeypot, { target: { value: 'filled-by-script' } })
  await user.click(screen.getByRole('button', { name: 'Create account' }))
  await waitFor(() =>
    expect(api.post).toHaveBeenCalledWith(
      '/api/user/register',
      expect.objectContaining({
        username: 'guest',
        contact_note: 'filled-by-script',
        device_fingerprint: expect.stringMatching(/^[0-9a-f]{64}$/),
      }),
      expect.anything()
    )
  )
})

test('registration requires the identity fields when the site enables real-name verification', async () => {
  const user = userEvent.setup()
  const post = vi.spyOn(api, 'post').mockResolvedValue({
    data: { success: false, message: 'Registration failed' },
  })
  const view = await renderRegistration({
    email_verification: false,
    identity_verification_register_required: true,
  })
  expect(screen.getByRole('textbox', { name: 'Real name' })).toBeInTheDocument()
  expect(screen.getByRole('textbox', { name: 'ID number' })).toBeInTheDocument()

  await acceptLegalConsent(user)
  await user.type(screen.getByRole('textbox', { name: 'Username' }), 'guest')
  const passwords = view.container.querySelectorAll<HTMLInputElement>(
    'input[type="password"]'
  )
  await user.type(passwords[0], 'Example-password-2026!')
  await user.type(passwords[1], 'Example-password-2026!')
  await user.click(screen.getByRole('button', { name: 'Create account' }))

  expect(await screen.findByText('Enter your real name')).toBeInTheDocument()
  expect(post.mock.calls.some(([url]) => url === '/api/user/register')).toBe(
    false
  )
})

test('registration posts the normalized identity fields', async () => {
  const user = userEvent.setup()
  vi.spyOn(api, 'post').mockResolvedValue({
    data: { success: false, message: 'Registration failed' },
  })
  const view = await renderRegistration({
    email_verification: false,
    identity_verification_register_required: true,
  })
  await acceptLegalConsent(user)
  await user.type(screen.getByRole('textbox', { name: 'Username' }), 'guest')
  const passwords = view.container.querySelectorAll<HTMLInputElement>(
    'input[type="password"]'
  )
  await user.type(passwords[0], 'Example-password-2026!')
  await user.type(passwords[1], 'Example-password-2026!')
  await user.type(screen.getByRole('textbox', { name: 'Real name' }), ' 张三 ')
  await user.type(
    screen.getByRole('textbox', { name: 'ID number' }),
    '11010519491231002x'
  )
  await user.click(screen.getByRole('button', { name: 'Create account' }))

  await waitFor(() =>
    expect(api.post).toHaveBeenCalledWith(
      '/api/user/register',
      expect.objectContaining({
        identity_real_name: '张三',
        identity_id_number: '11010519491231002X',
      }),
      expect.anything()
    )
  )
})
