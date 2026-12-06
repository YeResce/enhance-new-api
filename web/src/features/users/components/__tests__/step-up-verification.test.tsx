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
import type { Row } from '@tanstack/react-table'
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createInstance } from 'i18next'
import { useEffect } from 'react'
import { I18nextProvider } from 'react-i18next'
import { toast } from 'sonner'
import { afterEach, expect, it, vi } from 'vitest'

import zhTW from '@/i18n/locales/zh-TW.json'
import zhCN from '@/i18n/locales/zh.json'
import { api } from '@/lib/api'
import { useAuthStore } from '@/stores/auth-store'

import { USER_ROLE } from '../../constants'
import type { User } from '../../types'
import { DataTableRowActions } from '../data-table-row-actions'
import { UsersDeleteDialog } from '../users-delete-dialog'
import { UsersPrimaryButtons } from '../users-primary-buttons'
import { UsersProvider, useUsers } from '../users-provider'

const target: User = {
  id: 2,
  username: 'managed-user',
  display_name: 'Managed user',
  role: 1,
  status: 1,
  quota: 0,
  used_quota: 0,
  request_count: 0,
  group: 'default',
}

function mockVerification(
  scope: string,
  proofToken: string,
  getResponse?: (url: string) => unknown
) {
  vi.spyOn(api, 'get').mockImplementation(async (url) => {
    if (url === '/api/verify/methods') {
      return {
        data: {
          success: true,
          data: {
            scope,
            methods: [{ method: '2fa', available: true }],
            oauth_providers: [],
            password_encryption_enabled: false,
          },
        },
      }
    }
    return { data: { success: true, data: getResponse?.(url) ?? [] } }
  })
  return {
    data: {
      success: true,
      data: {
        proof_token: proofToken,
        method: '2fa',
        scope,
        expires_at: Math.floor(Date.now() / 1000) + 60,
      },
    },
  }
}

function OpenDeleteDialog() {
  const users = useUsers()
  useEffect(() => {
    users.setCurrentRow(target)
    users.setOpen('delete')
    // The harness only seeds provider state once on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return null
}

function renderInProvider(children: React.ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <QueryClientProvider client={client}>
      <UsersProvider>{children}</UsersProvider>
    </QueryClientProvider>
  )
}

async function completeTwoFactorVerification() {
  await userEvent.type(
    await screen.findByLabelText('Authenticator code or backup code'),
    '123456'
  )
  await userEvent.click(screen.getByRole('button', { name: 'Verify' }))
}

afterEach(() => {
  cleanup()
  useAuthStore.getState().auth.reset()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('deleting a user sends the request only with a single-use proof for that user', async () => {
  const proof = mockVerification('admin.user.delete', 'delete-proof')
  const post = vi.spyOn(api, 'post').mockResolvedValue(proof)
  const del = vi
    .spyOn(api, 'delete')
    .mockResolvedValue({ data: { success: true } })
  renderInProvider(
    <>
      <OpenDeleteDialog />
      <UsersDeleteDialog />
    </>
  )
  await userEvent.click(await screen.findByRole('button', { name: 'Delete' }))
  await screen.findByLabelText('Authenticator code or backup code')
  expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  expect(del).not.toHaveBeenCalled()
  await completeTwoFactorVerification()
  await waitFor(() =>
    expect(del).toHaveBeenCalledWith(
      '/api/user/2/',
      expect.objectContaining({
        headers: { 'X-Security-Proof': 'delete-proof' },
        singleUseAuthorization: true,
      })
    )
  )
  expect(post).toHaveBeenCalledWith(
    '/api/verify',
    expect.objectContaining({
      scope: 'admin.user.delete',
      context: { user_id: 2 },
    }),
    expect.anything()
  )
})

it('cancelling verification leaves the user untouched and returns to the confirmation', async () => {
  mockVerification('admin.user.delete', 'delete-proof')
  const del = vi.spyOn(api, 'delete')
  renderInProvider(
    <>
      <OpenDeleteDialog />
      <UsersDeleteDialog />
    </>
  )
  await userEvent.click(await screen.findByRole('button', { name: 'Delete' }))
  await screen.findByLabelText('Authenticator code or backup code')
  await userEvent.keyboard('{Escape}')
  await screen.findByRole('alertdialog')
  expect(del).not.toHaveBeenCalled()
})

it('disabling a user from the row menu binds the proof to the user and action', async () => {
  const proof = mockVerification('admin.user.manage', 'manage-proof')
  const post = vi.spyOn(api, 'post').mockImplementation(async (url) => {
    if (url === '/api/verify') return proof
    if (url === '/api/user/manage') return { data: { success: true } }
    throw new Error(`Unexpected POST ${url}`)
  })
  renderInProvider(
    <DataTableRowActions row={{ original: target } as Row<User>} />
  )
  await userEvent.click(screen.getByRole('button', { name: 'Open menu' }))
  await userEvent.click(
    await screen.findByRole('menuitem', { name: 'Disable' })
  )
  expect(post).not.toHaveBeenCalledWith(
    '/api/user/manage',
    expect.anything(),
    expect.anything()
  )
  await completeTwoFactorVerification()
  await waitFor(() =>
    expect(post).toHaveBeenCalledWith(
      '/api/user/manage',
      { id: 2, action: 'disable' },
      expect.objectContaining({
        headers: { 'X-Security-Proof': 'manage-proof' },
        singleUseAuthorization: true,
      })
    )
  )
  expect(post).toHaveBeenCalledWith(
    '/api/verify',
    expect.objectContaining({
      scope: 'admin.user.manage',
      context: { user_id: 2, action: 'disable' },
    }),
    expect.anything()
  )
})

it('requires personal real-name verification when the browser has no crypto.randomUUID', async () => {
  // crypto.randomUUID only exists in secure contexts, while a self-hosted site
  // may be served over plain HTTP, where the action must still work.
  const getRandomValues = crypto.getRandomValues.bind(crypto)
  vi.stubGlobal('crypto', { getRandomValues })
  const proof = mockVerification('admin.user.restriction', 'restriction-proof')
  const post = vi.spyOn(api, 'post').mockImplementation(async (url) => {
    if (url === '/api/verify') return proof
    return { data: { success: true, data: { id: 9, affected: 1 } } }
  })
  renderInProvider(
    <DataTableRowActions row={{ original: target } as Row<User>} />
  )

  const action = 'Require personal real-name verification'
  await userEvent.click(screen.getByRole('button', { name: 'Open menu' }))
  await userEvent.click(await screen.findByRole('menuitem', { name: action }))
  const confirm = await screen.findByRole('alertdialog', { name: action })
  await userEvent.click(within(confirm).getByRole('button', { name: action }))
  await completeTwoFactorVerification()

  await waitFor(() => {
    const call = post.mock.calls.find(
      ([url]) => url === '/api/user/2/identity-requirement'
    )
    expect(call).toBeTruthy()
    expect(call?.[1]).toEqual({
      submission: expect.stringMatching(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
      ),
    })
  })
})

it('cancels an unverified account’s pending request with proof bound to that request', async () => {
  useAuthStore.getState().auth.setUser({
    id: 1,
    username: 'admin',
    role: USER_ROLE.ADMIN,
  })
  const proof = mockVerification('admin.user.restriction', 'cancel-proof')
  const post = vi.spyOn(api, 'post').mockResolvedValue(proof)
  const del = vi.spyOn(api, 'delete').mockResolvedValue({
    data: { success: true },
  })
  const row = {
    original: { ...target, require_identity_id: 15, identity_verified: 0 },
  } as Row<User>
  renderInProvider(<DataTableRowActions row={row} />)

  const action = 'Cancel real-name verification requirement'
  await userEvent.click(screen.getByRole('button', { name: 'Open menu' }))
  await userEvent.click(await screen.findByRole('menuitem', { name: action }))
  const confirm = await screen.findByRole('alertdialog', { name: action })
  await userEvent.click(within(confirm).getByRole('button', { name: action }))
  expect(del).not.toHaveBeenCalled()
  await completeTwoFactorVerification()

  expect(post).toHaveBeenCalledWith(
    '/api/verify',
    expect.objectContaining({
      scope: 'admin.user.restriction',
      context: { user_id: 2, action: 'cancel_identity', reference: '15' },
    }),
    expect.anything()
  )
  await waitFor(() =>
    expect(del).toHaveBeenCalledWith(
      '/api/user/2/identity-requirement',
      expect.objectContaining({
        data: { request_id: 15 },
        headers: { 'X-Security-Proof': 'cancel-proof' },
        singleUseAuthorization: true,
      })
    )
  )
})

it.each([
  { status: 'verified', identityVerified: 1, requestId: 15 },
  { status: 'without a pending request', identityVerified: 0, requestId: 0 },
])(
  'hides cancellation for an account $status',
  async ({ identityVerified, requestId }) => {
    useAuthStore.getState().auth.setUser({
      id: 1,
      username: 'admin',
      role: USER_ROLE.ADMIN,
    })
    renderInProvider(
      <DataTableRowActions
        row={
          {
            original: {
              ...target,
              require_identity_id: requestId,
              identity_verified: identityVerified,
            },
          } as Row<User>
        }
      />
    )

    await userEvent.click(screen.getByRole('button', { name: 'Open menu' }))
    const menu = await screen.findByRole('menu')
    expect(
      within(menu).queryByRole('menuitem', {
        name: 'Cancel real-name verification requirement',
      })
    ).not.toBeInTheDocument()
  }
)

it('previews sitewide verification and reports the actual result after step-up', async () => {
  useAuthStore.getState().auth.setUser({
    id: 1,
    username: 'root',
    role: USER_ROLE.ROOT,
  })
  const submission = '0ebd7ecb-22cb-4d3e-9927-d2fa10839b62'
  vi.spyOn(crypto, 'randomUUID').mockReturnValue(submission)
  const proof = mockVerification(
    'admin.user.restriction',
    'restriction-proof',
    (url) => {
      expect(url).toBe('/api/user/identity-requirement/preview')
      return { affected: 8 }
    }
  )
  const post = vi.spyOn(api, 'post').mockImplementation(async (url) => {
    if (url === '/api/verify') return proof
    expect(url).toBe('/api/user/identity-requirement')
    return { data: { success: true, data: { id: 13, affected: 7 } } }
  })
  const success = vi.spyOn(toast, 'success')
  renderInProvider(<UsersPrimaryButtons />)

  const action = 'Require verification sitewide'
  await userEvent.click(screen.getByRole('button', { name: action }))
  const confirm = await screen.findByRole('alertdialog', { name: action })
  expect(
    within(confirm).getByText(/Estimated accounts affected: 8/)
  ).toBeVisible()
  await userEvent.click(within(confirm).getByRole('button', { name: action }))
  expect(post).not.toHaveBeenCalled()
  await completeTwoFactorVerification()

  await waitFor(() =>
    expect(post).toHaveBeenCalledWith(
      '/api/user/identity-requirement',
      { submission },
      expect.objectContaining({
        headers: { 'X-Security-Proof': 'restriction-proof' },
        singleUseAuthorization: true,
      })
    )
  )
  expect(post).toHaveBeenCalledWith(
    '/api/verify',
    expect.objectContaining({
      scope: 'admin.user.restriction',
      context: {
        user_id: 0,
        action: 'require_identity',
        reference: submission,
      },
    }),
    expect.anything()
  )
  expect(success).toHaveBeenCalledWith(
    'Verification request #13 affected 7 accounts.'
  )
})

it.each([
  {
    lng: 'zhCN',
    title: '发起全站实名认证',
    description: '预计影响 8 个账户。提交时会计算实际人数。',
  },
  {
    lng: 'zhTW',
    title: '發起全站實名認證',
    description: '預計影響 8 個帳戶。提交時會計算實際人數。',
  },
])(
  'localizes the sitewide verification preview in $lng',
  async ({ lng, title, description }) => {
    const i18n = createInstance()
    await i18n.init({ lng, resources: { zhCN, zhTW }, nsSeparator: false })
    useAuthStore.getState().auth.setUser({
      id: 1,
      username: 'root',
      role: USER_ROLE.ROOT,
    })
    vi.spyOn(api, 'get').mockResolvedValue({
      data: { success: true, data: { affected: 8 } },
    })
    renderInProvider(
      <I18nextProvider i18n={i18n}>
        <UsersPrimaryButtons />
      </I18nextProvider>
    )

    await userEvent.click(screen.getByRole('button', { name: title }))

    const confirm = await screen.findByRole('alertdialog', { name: title })
    expect(within(confirm).getByText(description)).toBeVisible()
    expect(within(confirm).getByRole('button', { name: title })).toBeVisible()
  }
)
