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
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { api } from '@/lib/api'
import { STATUS_QUERY_KEY } from '@/lib/status-query'

import { UserAuthForm } from '../sign-in/components/user-auth-form'
import { SignUpForm } from '../sign-up/components/sign-up-form'

// No legal document is configured on this site, so the consent checkbox must
// still be rendered and enforced on both auth pages.
const status = {
  email_verification: false,
  password_login_enabled: true,
  register_enabled: true,
  turnstile_check: false,
}

function renderAuthForm(form: ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  client.setQueryData(STATUS_QUERY_KEY, status)
  const router = createRouter({
    routeTree: createRootRoute({ component: () => form }),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  })
  return render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  )
}

beforeEach(() => {
  localStorage.clear()
  vi.spyOn(api, 'get').mockResolvedValue({
    data: { success: true, data: status },
  })
})
afterEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
})

test('sign-in stays blocked until the legal terms are accepted', async () => {
  const user = userEvent.setup()
  const post = vi.spyOn(api, 'post').mockResolvedValue({
    data: { success: false, message: 'Login failed' },
  })
  renderAuthForm(<UserAuthForm />)

  const submit = await screen.findByRole('button', { name: 'Sign in' })
  await user.type(
    screen.getByRole('textbox', { name: 'Username or Email' }),
    'guest'
  )
  await user.type(screen.getByPlaceholderText('Enter password'), 'secret')
  expect(submit).toBeDisabled()

  await user.click(submit)
  expect(post).not.toHaveBeenCalled()

  const consent = screen.getByRole('checkbox', {
    name: /I have read and agree to the/,
  })
  await user.click(consent)
  expect(submit).toBeEnabled()

  await user.click(submit)
  await waitFor(() =>
    expect(post).toHaveBeenCalledWith(
      '/api/user/login?turnstile=',
      expect.objectContaining({ username: 'guest' }),
      expect.anything()
    )
  )
})

test('registration stays blocked until the legal terms are accepted', async () => {
  const user = userEvent.setup()
  const post = vi.spyOn(api, 'post').mockResolvedValue({
    data: { success: false, message: 'Registration failed' },
  })
  const view = renderAuthForm(<SignUpForm />)

  const submit = await screen.findByRole('button', { name: 'Create account' })
  await user.type(screen.getByRole('textbox', { name: 'Username' }), 'guest')
  const passwords = view.container.querySelectorAll<HTMLInputElement>(
    'input[type="password"]'
  )
  await user.type(passwords[0], 'Example-password-2026!')
  await user.type(passwords[1], 'Example-password-2026!')
  expect(submit).toBeDisabled()

  await user.click(submit)
  expect(post).not.toHaveBeenCalled()

  const consent = screen.getByRole('checkbox', {
    name: /I have read and agree to the/,
  })
  await user.click(consent)
  expect(submit).toBeEnabled()

  await user.click(submit)
  await waitFor(() =>
    expect(post).toHaveBeenCalledWith(
      '/api/user/register',
      expect.objectContaining({ username: 'guest' }),
      expect.anything()
    )
  )
})
