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
  RouterProvider,
} from '@tanstack/react-router'
import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createInstance } from 'i18next'
import { I18nextProvider } from 'react-i18next'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'
import { useAuthStore } from '@/stores/auth-store'

import { TeamWorkspace } from '..'
import type { TeamSelfData, TeamSelfMember } from '../types'

const i18n = createInstance()
await i18n.init({
  lng: 'en',
  resources: { en: { translation: {} } },
  initAsync: false,
})

const currentMember: TeamSelfMember = {
  id: 3,
  user_id: 7,
  username: 'alex',
  display_name: 'Alex',
  role: 'member',
  status: 'active',
  capabilities: [],
  model_limits: '',
  base_limit: 0,
  cycle_base_used: 0,
  cycle_addon_used: 0,
  cycle_standard_tokens: 0,
  cycle_requests: 0,
  seat_id: 0,
  seat_status: '',
  joined_at: 0,
  activated_at: 0,
}
const teamSelf: TeamSelfData = {
  team: {
    id: 11,
    name: 'Studio',
    owner_id: 8,
    status: 'active',
    created_at: 0,
  },
  member: currentMember,
  seat: null,
  subscription: null,
  quota: null,
  key_groups: ['priority'],
}
const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false } },
})

function mockTeamApi(
  member = currentMember,
  responses: Record<string, (params: { p?: number }) => unknown> = {}
) {
  return vi.spyOn(api, 'get').mockImplementation(async (url, config) => {
    if (responses[url]) {
      return { data: responses[url](config?.params ?? {}) }
    }
    switch (url) {
      case '/api/team/self':
        return { data: { success: true, data: { ...teamSelf, member } } }
      case '/api/team/members':
        return { data: { success: true, data: [member] } }
      case '/api/team/tokens':
        return { data: { success: true, data: { items: [] } } }
      case '/api/team/usage/members':
        return {
          data: {
            success: true,
            data: [{ member_id: member.id, requests: 12, total_tokens: 2500 }],
          },
        }
      case '/api/team/join-requests':
        return { data: { success: true, data: { items: [] } } }
      case '/api/team/usage/summary':
        return {
          data: {
            success: true,
            data: {
              summary: { requests: 12, total_tokens: 2500 },
              seats: { active: 9 },
            },
          },
        }
      case '/api/team/usage/records':
        return {
          data: {
            success: true,
            data: {
              total: 1,
              items: [
                {
                  id: 19,
                  member_id: member.id,
                  model: 'model-a',
                  total_tokens: 2500,
                  quota: 0,
                  status: 'consumed',
                  created_at: 1,
                },
              ],
            },
          },
        }
      case '/api/team/subscription':
        return {
          data: {
            success: true,
            data: {
              subscription: {
                status: 'active',
                seat_count: 5,
                end_time: 1800000000,
              },
              orders: [],
            },
          },
        }
      case '/api/team/packs':
        return {
          data: { success: true, data: { packs: [], shared_pool: false } },
        }
      default:
        throw new Error(`Unexpected request to ${url}`)
    }
  })
}

async function renderWorkspace(initialEntry: string) {
  const root = createRootRoute()
  const authenticated = createRoute({
    getParentRoute: () => root,
    id: '_authenticated',
  })
  const team = createRoute({
    getParentRoute: () => authenticated,
    path: 'team/$section',
    component: TeamWorkspace,
  })
  const plans = createRoute({
    getParentRoute: () => root,
    path: 'team-plans',
  })
  const bill = createRoute({
    getParentRoute: () => root,
    path: 'bills/$billId',
  })
  const history = createMemoryHistory({ initialEntries: [initialEntry] })
  const router = createRouter({
    routeTree: root.addChildren([
      authenticated.addChildren([team]),
      plans,
      bill,
    ]),
    history,
  })
  await router.load()
  render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </I18nextProvider>
  )
  return history
}

beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  useAuthStore.getState().auth.setUser({ id: 7, role: 1, username: 'alex' })
})

afterEach(() => {
  cleanup()
  queryClient.clear()
  useAuthStore.getState().auth.reset('idle')
  vi.restoreAllMocks()
})

it('keeps member navigation current when opening join requests by keyboard and moving through history', async () => {
  mockTeamApi({ ...currentMember, capabilities: ['manage_members'] })
  const history = await renderWorkspace('/team/members')
  const user = userEvent.setup()
  const primary = await screen.findByRole('navigation', {
    name: 'Team navigation',
  })
  const list = within(primary).getByRole('link', { name: 'Members & Seats' })
  const requests = within(primary).getByRole('link', {
    name: 'Join Requests',
  })

  expect(list).toHaveAttribute('aria-current', 'page')
  list.focus()
  await user.tab()
  expect(requests).toHaveFocus()
  await user.keyboard('{Enter}')
  expect(await screen.findByText('No pending join requests')).toBeVisible()
  expect(requests).toHaveAttribute('aria-current', 'page')
  expect(list).not.toHaveAttribute('aria-current')

  act(() => history.back())
  await waitFor(() => expect(list).toHaveAttribute('aria-current', 'page'))
  act(() => history.forward())
  await waitFor(() => expect(requests).toHaveAttribute('aria-current', 'page'))
})

it('opens a saved join-requests URL for owners', async () => {
  mockTeamApi({ ...currentMember, role: 'owner' })
  await renderWorkspace('/team/requests')

  expect(await screen.findByText('No pending join requests')).toBeVisible()
  expect(screen.getByRole('link', { name: 'Join Requests' })).toHaveAttribute(
    'aria-current',
    'page'
  )
})

it('returns a member without management access to the member list from a join-requests URL', async () => {
  const get = mockTeamApi()
  const history = await renderWorkspace('/team/requests')

  expect(await screen.findByText('Alex')).toBeVisible()
  expect(history.location.pathname).toBe('/team/members')
  expect(
    screen.queryByRole('link', { name: 'Join Requests' })
  ).not.toBeInTheDocument()
  expect(get).not.toHaveBeenCalledWith(
    '/api/team/join-requests',
    expect.anything()
  )
})

it('shows personal membership and links to personal request usage for ordinary members', async () => {
  const get = mockTeamApi()
  await renderWorkspace('/team/overview')

  expect(await screen.findByRole('heading', { name: 'Studio' })).toBeVisible()
  expect(screen.getByText('No seat assigned')).toBeVisible()
  expect(screen.getByText('My usage')).toBeVisible()
  expect(
    screen.queryByText('Team usage', { exact: true })
  ).not.toBeInTheDocument()
  expect(await screen.findByText('2,500')).toBeVisible()
  expect(
    screen.queryByText('Available', { exact: true })
  ).not.toBeInTheDocument()

  await userEvent.click(screen.getByRole('link', { name: 'View usage' }))
  expect(await screen.findByText('model-a')).toBeVisible()
  expect(screen.getByText('Showing your own usage only')).toBeVisible()
  expect(screen.queryByText('Usage by member')).not.toBeInTheDocument()
  expect(
    screen.queryByRole('columnheader', { name: 'Member ID' })
  ).not.toBeInTheDocument()
  expect(get).not.toHaveBeenCalledWith('/api/team/usage/members')
})

it('offers a retry for a failed team request and shows the marketplace for a successful empty result', async () => {
  vi.spyOn(api, 'get')
    .mockResolvedValueOnce({
      data: { success: false, message: 'Request failed' },
    })
    .mockResolvedValueOnce({ data: { success: true, data: null } })
    .mockResolvedValueOnce({ data: { success: true, data: [] } })
  await renderWorkspace('/team/overview')

  const retry = await screen.findByRole('button', { name: 'Retry' })
  expect(
    screen.queryByRole('link', { name: 'Browse Team Plans' })
  ).not.toBeInTheDocument()
  await userEvent.click(retry)
  expect(
    await screen.findByRole('link', { name: 'Browse Team Plans' })
  ).toHaveAttribute('href', '/team-plans')
  expect(
    await screen.findByText('No invitations or pending requests')
  ).toBeVisible()
})

it('puts the prefilled join form before the empty inbox and submits it by keyboard', async () => {
  let invitations: { id: number; mode: string; team_name: string }[] = []
  mockTeamApi(currentMember, {
    '/api/team/self': () => ({ success: true, data: null }),
    '/api/team/invitations/self': () => ({ success: true, data: invitations }),
  })
  const post = vi.spyOn(api, 'post').mockImplementation(async () => {
    invitations = [{ id: 41, mode: 'link', team_name: 'Studio' }]
    return { data: { success: true } }
  })
  const { href } = window.location
  const historyState = window.history.state
  window.history.replaceState(historyState, '', '#invite=sample-invite')

  try {
    await renderWorkspace('/team/overview#invite=sample-invite')
    const user = userEvent.setup()
    const join = await screen.findByRole('region', {
      name: 'Join with an invitation link',
    })
    const inbox = screen.getByRole('region', {
      name: 'Invitations and requests',
    })
    const plans = screen.getByRole('link', { name: 'Browse Team Plans' })
    expect(join.compareDocumentPosition(inbox)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING
    )
    expect(inbox.compareDocumentPosition(plans)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING
    )
    expect(
      await within(inbox).findByText('No invitations or pending requests')
    ).toBeVisible()

    const field = within(join).getByRole('textbox', {
      name: 'Team invitation link',
    })
    expect(field).toHaveValue('sample-invite')
    field.focus()
    expect(field).toHaveFocus()
    expect(
      within(join).getByRole('button', { name: 'Request to Join' })
    ).toBeEnabled()
    await user.keyboard('{Enter}')
    expect(post).toHaveBeenCalled()

    expect(await within(inbox).findByText('Pending approval')).toBeVisible()
    expect(within(inbox).getByText('Studio')).toBeVisible()
    expect(
      within(inbox).queryByRole('button', { name: 'Accept' })
    ).not.toBeInTheDocument()
    expect(post).toHaveBeenCalledExactlyOnceWith(
      '/api/team/invitations/apply',
      {
        token: 'sample-invite',
      }
    )
    expect(field).toHaveValue('')
    expect(window.location.hash).toBe('')
  } finally {
    window.history.replaceState(historyState, '', href)
  }
})

it('keeps the join form available when the inbox fails, then recovers direct invitation actions', async () => {
  let failInbox = true
  mockTeamApi(currentMember, {
    '/api/team/self': () => ({ success: true, data: null }),
    '/api/team/invitations/self': () => ({
      success: !failInbox,
      data: [{ id: 42, mode: 'username', team_name: 'Workshop' }],
    }),
  })
  const post = vi
    .spyOn(api, 'post')
    .mockResolvedValue({ data: { success: true } })
  await renderWorkspace('/team/overview')
  const inbox = await screen.findByRole('region', {
    name: 'Invitations and requests',
  })
  const retry = await within(inbox).findByRole('button', { name: 'Retry' })
  expect(
    screen.getByRole('textbox', { name: 'Team invitation link' })
  ).toBeEnabled()
  failInbox = false
  await userEvent.click(retry)

  const accept = await within(inbox).findByRole('button', { name: 'Accept' })
  expect(within(inbox).getByRole('button', { name: 'Decline' })).toBeEnabled()
  expect(within(inbox).getByText('Workshop')).toBeVisible()
  await userEvent.click(accept)
  expect(post).toHaveBeenCalledExactlyOnceWith(
    '/api/team/invitations/42/accept'
  )
})

it.each([true, false])(
  'shows subscription actions according to billing access (%s)',
  async (canManageBilling) => {
    mockTeamApi({
      ...currentMember,
      capabilities: canManageBilling ? ['manage_billing'] : [],
    })
    await renderWorkspace('/team/billing')

    expect(
      (await screen.findByText('Seats')).nextElementSibling
    ).toHaveTextContent('5')
    const purchase = screen.queryByRole('link', { name: 'Purchase Seats' })
    const renew = screen.queryByRole('button', { name: 'Renew' })
    if (canManageBilling) {
      expect(purchase).toHaveAttribute('href', '/team-plans')
      expect(renew).toBeEnabled()
    } else {
      expect(purchase).not.toBeInTheDocument()
      expect(renew).not.toBeInTheDocument()
    }
  }
)

it.each([
  { role: 'owner', action: 'Dissolve', canRename: true },
  { role: 'admin', action: 'Leave', canRename: true },
  { role: 'member', action: 'Leave', canRename: false },
])(
  'shows settings actions available to a team $role',
  async ({ role, action, canRename }) => {
    mockTeamApi({ ...currentMember, role })
    await renderWorkspace('/team/settings')

    expect(await screen.findByRole('button', { name: action })).toBeVisible()
    expect(
      screen.queryByRole('button', {
        name: role === 'owner' ? 'Leave' : 'Dissolve',
      })
    ).not.toBeInTheDocument()
    const name = screen.queryByRole('textbox', { name: 'Team Name' })
    if (canRename) {
      expect(name).toHaveValue('Studio')
    } else {
      expect(name).not.toBeInTheDocument()
    }
  }
)

it.each([
  ['overview', 'Overview'],
  ['members', 'Members & Seats'],
  ['requests', 'Join Requests'],
  ['keys', 'Team Keys'],
  ['usage', 'Usage'],
  ['billing', 'Subscription & Billing'],
  ['settings', 'Settings'],
])(
  'opens /team/%s with the corresponding page selected',
  async (section, label) => {
    mockTeamApi({ ...currentMember, role: 'owner' })
    await renderWorkspace(`/team/${section}?source=bookmark`)

    expect(await screen.findByRole('heading', { name: label })).toBeVisible()
    expect(
      within(
        screen.getByRole('navigation', { name: 'Team navigation' })
      ).getByRole('link', { name: label })
    ).toHaveAttribute('aria-current', 'page')
  }
)

it('opens the narrow menu by keyboard and remembers the new current page', async () => {
  const matchMedia = window.matchMedia.bind(window)
  vi.spyOn(window, 'matchMedia').mockImplementation((query) => ({
    ...matchMedia(query),
    matches: query === '(width < 64rem)' || query === '(width < 48rem)',
  }))
  mockTeamApi({
    ...currentMember,
    role: 'admin',
    capabilities: ['manage_members'],
  })
  await renderWorkspace('/team/members')
  const user = userEvent.setup()
  const menu = await screen.findByRole('button', {
    name: 'Current page Members & Seats',
  })
  menu.focus()
  await user.keyboard('{Enter}')
  expect(
    await screen.findByRole('menuitem', { name: 'Members & Seats' })
  ).toHaveAttribute('aria-current', 'page')
  await user.keyboard('{Home}{ArrowDown}{ArrowDown}{Enter}')
  expect(
    await screen.findByRole('button', { name: 'Current page Join Requests' })
  ).toBeVisible()
})

it('keeps usage and member-management capabilities independent', async () => {
  const get = mockTeamApi({
    ...currentMember,
    role: 'admin',
    capabilities: ['view_usage'],
  })
  await renderWorkspace('/team/usage')

  expect(await screen.findByText('model-a')).toBeVisible()
  expect(screen.getByText('Usage by member')).toBeVisible()
  expect(
    within(
      screen.getByText('model-a').closest('table') ?? document.body
    ).getByRole('columnheader', { name: 'Member' })
  ).toBeVisible()
  expect(
    screen.queryByRole('link', { name: 'Join Requests' })
  ).not.toBeInTheDocument()
  expect(get).toHaveBeenCalledWith('/api/team/usage/members')
})

it('blocks duplicate decisions, retries a failed approval and returns from an emptied last page', async () => {
  let lastRequestPending = true
  const get = mockTeamApi(
    { ...currentMember, role: 'owner' },
    {
      '/api/team/join-requests': ({ p }) => {
        const items = []
        if (p === 1) {
          items.push({ id: 17, invitee_hint: 'First applicant', created_at: 1 })
        } else if (lastRequestPending) {
          items.push({ id: 18, invitee_hint: 'Last applicant', created_at: 1 })
        }
        return {
          success: true,
          data: { total: lastRequestPending ? 11 : 10, items },
        }
      },
    }
  )
  let failApproval = () => {}
  const approval = new Promise<{ data: { success: boolean } }>((resolve) => {
    failApproval = () => resolve({ data: { success: false } })
  })
  const post = vi
    .spyOn(api, 'post')
    .mockReturnValueOnce(approval)
    .mockImplementationOnce(async () => {
      lastRequestPending = false
      return { data: { success: true } }
    })
  await renderWorkspace('/team/requests')
  const user = userEvent.setup()
  expect(await screen.findByText('First applicant')).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Go to next page' }))
  expect(await screen.findByText('Last applicant')).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Approve' }))
  expect(screen.getByRole('button', { name: 'Approve' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Reject' })).toBeDisabled()
  await user.click(screen.getByRole('button', { name: 'Reject' }))
  expect(post).toHaveBeenCalledTimes(1)
  failApproval()
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Approve' })).toBeEnabled()
  )
  await user.click(screen.getByRole('button', { name: 'Approve' }))
  await waitFor(() => expect(screen.getByText('First applicant')).toBeVisible())
  expect(post).toHaveBeenLastCalledWith('/api/team/join-requests/18/approve', {
    seat_id: undefined,
  })
  expect(get).toHaveBeenCalledWith('/api/team/join-requests', {
    params: { p: 2, page_size: 10 },
  })
  expect(
    get.mock.calls.filter(([url]) => url === '/api/team/self')
  ).toHaveLength(2)
})

it.each([true, false])(
  'creates an add-on order for the configured recipient (shared=%s)',
  async (sharedPool) => {
    mockTeamApi(
      { ...currentMember, role: 'admin', capabilities: ['manage_billing'] },
      {
        '/api/team/packs': () => ({
          success: true,
          data: {
            shared_pool: sharedPool,
            packs: [{ id: 4, name: 'Extra', quota: 1000, price: 10 }],
          },
        }),
        '/api/team/seats': () => ({
          success: true,
          data: [
            { id: 51, seat_index: 2, status: 'active' },
            { id: 52, seat_index: 3, status: 'available' },
          ],
        }),
      }
    )
    let failPurchase = () => {}
    const purchase = new Promise<{ data: { success: boolean } }>((resolve) => {
      failPurchase = () => resolve({ data: { success: false } })
    })
    const post = vi
      .spyOn(api, 'post')
      .mockReturnValueOnce(purchase)
      .mockResolvedValueOnce({
        data: { success: true, data: { trade_no: 'bill-1' } },
      })
    const history = await renderWorkspace('/team/billing')
    const user = userEvent.setup()
    const buy = await screen.findByRole('button', { name: 'Buy' })
    if (sharedPool) {
      expect(
        screen.getByText('Add-on recipient is the team pool')
      ).toBeVisible()
      expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
    } else {
      expect(buy).toBeDisabled()
      const seat = screen.getByRole('combobox', { name: 'Target seat' })
      await waitFor(() => expect(seat).toBeEnabled())
      await user.click(seat)
      expect(
        screen.queryByRole('option', { name: '#3' })
      ).not.toBeInTheDocument()
      await user.click(await screen.findByRole('option', { name: '#2' }))
    }
    await user.click(buy)
    expect(screen.getByRole('button', { name: 'Processing' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Renew' })).toBeDisabled()
    expect(post).toHaveBeenCalledTimes(1)
    failPurchase()
    expect(await screen.findByRole('button', { name: 'Buy' })).toBeEnabled()
    expect(history.location.pathname).toBe('/team/billing')
    await user.click(screen.getByRole('button', { name: 'Buy' }))
    await waitFor(() => expect(history.location.pathname).toBe('/bills/bill-1'))
    expect(post).toHaveBeenLastCalledWith('/api/team/orders', {
      kind: 'addon',
      pack_id: 4,
      ...(sharedPool ? {} : { seat_id: 51 }),
    })
  }
)

it('limits key reveal to the owner and clears plaintext from dialogs and query data', async () => {
  const get = mockTeamApi(
    { ...currentMember, role: 'admin', capabilities: ['manage_keys'] },
    {
      '/api/team/members': () => ({
        success: true,
        data: [
          currentMember,
          { ...currentMember, user_id: 9, display_name: 'Casey' },
          {
            ...currentMember,
            user_id: 10,
            display_name: 'Sam',
            status: 'pending_activation',
          },
        ],
      }),
      '/api/team/tokens': () => ({
        success: true,
        data: {
          items: [
            { id: 21, user_id: 7, name: 'Own key', key: 'abc***', status: 1 },
            { id: 22, user_id: 9, name: 'Other key', key: 'def***', status: 1 },
          ],
        },
      }),
      '/api/team/tokens/21/key': () => ({
        success: true,
        data: { key: 'revealed-value' },
      }),
    }
  )
  const post = vi.spyOn(api, 'post').mockResolvedValue({
    data: { success: true, data: { key: 'created-value' } },
  })
  await renderWorkspace('/team/keys')
  const user = userEvent.setup()
  expect(await screen.findByText('def***')).toBeVisible()
  const otherRow = screen.getByRole('row', { name: /Other key/ })
  expect(
    within(otherRow).queryByRole('button', { name: 'View Key' })
  ).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'View Key' }))
  expect(await screen.findByText('revealed-value')).toBeVisible()
  expect(get).toHaveBeenCalledWith(
    '/api/team/tokens/21/key',
    expect.objectContaining({ fetchOptions: { cache: 'no-store' } })
  )
  await user.keyboard('{Escape}')
  await waitFor(() =>
    expect(screen.queryByText('revealed-value')).not.toBeInTheDocument()
  )
  await user.click(screen.getByRole('button', { name: 'Create Team Key' }))
  const dialog = await screen.findByRole('dialog', { name: 'Create Team Key' })
  expect(dialog).toHaveAttribute('data-side', 'right')
  await user.type(
    within(dialog).getByRole('textbox', { name: 'Name' }),
    'New key'
  )
  await user.click(
    within(dialog).getByRole('combobox', { name: 'Owning member' })
  )
  expect(screen.queryByRole('option', { name: 'Sam' })).not.toBeInTheDocument()
  await user.click(await screen.findByRole('option', { name: 'Casey' }))
  await user.click(within(dialog).getByRole('button', { name: '1 Hour' }))
  await user.click(
    within(dialog).getByRole('switch', { name: 'Unlimited Quota' })
  )
  await user.click(
    within(dialog).getByRole('button', { name: /Advanced Settings/ })
  )
  await user.type(
    within(dialog).getByRole('textbox', {
      name: 'IP Whitelist (supports CIDR)',
    }),
    '192.0.2.0/24'
  )
  await user.click(
    within(dialog).getByRole('switch', { name: 'Allow querying team quota' })
  )
  await user.click(within(dialog).getByRole('button', { name: 'Create' }))
  await waitFor(() => expect(dialog).not.toBeInTheDocument())
  expect(screen.queryByText('created-value')).not.toBeInTheDocument()
  expect(post).toHaveBeenCalledWith('/api/team/tokens', {
    name: 'New key',
    owner_user_id: 9,
    group: 'priority',
    expired_time: expect.any(Number),
    remain_quota: expect.any(Number),
    unlimited_quota: false,
    model_limits: [],
    allow_ips: '192.0.2.0/24',
    allow_team_quota_query: true,
    auto_groups: [],
    cross_group_retry: false,
  })
  await user.keyboard('{Escape}')
  await waitFor(() =>
    expect(screen.queryByText('created-value')).not.toBeInTheDocument()
  )
  await user.click(screen.getByRole('button', { name: 'Create Team Key' }))
  const ownDialog = await screen.findByRole('dialog', {
    name: 'Create Team Key',
  })
  await user.type(
    within(ownDialog).getByRole('textbox', { name: 'Name' }),
    'My key'
  )
  await user.click(within(ownDialog).getByRole('button', { name: 'Create' }))
  expect(await screen.findByText('created-value')).toBeVisible()
  await user.keyboard('{Escape}')
  await waitFor(() =>
    expect(screen.queryByText('created-value')).not.toBeInTheDocument()
  )
  const cachedQueries = JSON.stringify(
    queryClient.getQueriesData({ queryKey: ['team'] })
  )
  expect(cachedQueries).not.toMatch(/created-value|revealed-value/)
  expect(queryClient.getMutationCache().getAll()).toHaveLength(0)
})

it('creates a batch with a custom team Auto order when the inherited order is empty', async () => {
  mockTeamApi({ ...currentMember, role: 'owner' })
  const post = vi
    .spyOn(api, 'post')
    .mockResolvedValue({ data: { success: true } })
  await renderWorkspace('/team/keys')
  const user = userEvent.setup()
  await user.click(
    await screen.findByRole('button', { name: 'Create Team Key' })
  )
  const drawer = await screen.findByRole('dialog', { name: 'Create Team Key' })
  await user.type(
    within(drawer).getByRole('textbox', { name: 'Name' }),
    'Batch'
  )
  const quantity = within(drawer).getByRole('spinbutton', { name: 'Quantity' })
  await user.clear(quantity)
  await user.type(quantity, '2')
  expect(quantity).toHaveValue(2)
  await user.click(within(drawer).getByRole('combobox', { name: 'Group' }))
  await user.click(await screen.findByRole('option', { name: 'auto' }))
  const create = within(drawer).getByRole('button', { name: 'Create' })
  expect(create).toBeDisabled()
  await user.click(
    within(drawer).getByRole('combobox', { name: 'Add Auto group' })
  )
  await user.click(await screen.findByRole('option', { name: 'priority' }))
  expect(create).toBeEnabled()
  await user.click(create)
  await waitFor(() => expect(drawer).not.toBeInTheDocument())
  expect(post).toHaveBeenCalledTimes(2)
  expect(post).toHaveBeenNthCalledWith(
    1,
    '/api/team/tokens',
    expect.objectContaining({
      name: 'Batch',
      group: 'auto',
      auto_groups: ['priority'],
      cross_group_retry: true,
    })
  )
  expect(post).toHaveBeenNthCalledWith(
    2,
    '/api/team/tokens',
    expect.objectContaining({
      name: expect.stringMatching(/^Batch-/),
      group: 'auto',
      auto_groups: ['priority'],
    })
  )
})
