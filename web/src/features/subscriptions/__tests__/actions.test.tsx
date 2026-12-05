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
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { Subscriptions } from '../index'

vi.mock('@/features/team-admin/api', () => ({
  adjustTeamQuota: vi.fn(),
  createAdminTeamPack: vi.fn(),
  createAdminTeamPlan: vi.fn(),
  deleteAdminTeamPack: vi.fn(),
  getAdminTeamPacks: vi.fn().mockResolvedValue({ success: true, data: [] }),
  getAdminTeamPlans: vi.fn().mockResolvedValue({ success: true, data: [] }),
  getAdminTeams: vi.fn().mockResolvedValue({
    success: true,
    data: { items: [], total: 0 },
  }),
  getTeamLedger: vi.fn(),
  invalidateTeamSubscription: vi.fn(),
  patchAdminTeamPlanStatus: vi.fn(),
  updateAdminTeamPack: vi.fn(),
  updateAdminTeamPlan: vi.fn(),
}))

vi.mock('@/features/users/api', () => ({
  getGroups: vi.fn().mockResolvedValue({ success: true, data: ['default'] }),
}))

vi.mock('@/features/models/api', () => ({
  getModels: vi.fn().mockResolvedValue({
    success: true,
    data: { items: [], total: 0, page: 1, page_size: 100 },
  }),
}))

vi.mock('@/features/system-settings/hooks/use-system-options', () => ({
  getOptionValue: (_options: unknown, defaults: unknown) => defaults,
  useSystemOptions: () => ({ data: undefined }),
}))

vi.mock('../components/subscriptions-dialogs', () => ({
  SubscriptionsDialogs: () => null,
}))

vi.mock('../components/subscriptions-table', () => ({
  SubscriptionsTable: () => null,
}))

function renderSubscriptions() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <QueryClientProvider client={queryClient}>
      <Subscriptions />
    </QueryClientProvider>
  )
}

describe('subscription management primary actions', () => {
  it('places subscription service creation in the page actions and opens its drawer', async () => {
    const user = userEvent.setup()
    renderSubscriptions()

    const pageTitle = screen.getByRole('heading', {
      name: 'Subscription Management',
    })
    const pageActions = pageTitle.parentElement?.parentElement
    expect(pageActions).not.toBeNull()

    await user.click(screen.getByRole('tab', { name: 'Subscription Services' }))
    const createButton = within(pageActions as HTMLElement).getByRole(
      'button',
      { name: 'Create Subscription Service' }
    )
    expect(createButton).toBeVisible()
    expect(
      screen.getAllByRole('button', { name: 'Create Subscription Service' })
    ).toHaveLength(1)

    await user.click(createButton)
    const drawer = await screen.findByRole('dialog', {
      name: 'Create Subscription Service',
    })
    expect(drawer).toBeVisible()
    expect(drawer).toHaveAttribute('data-side', 'right')
  })

  it('places add-on pack creation in the page actions and opens its drawer', async () => {
    const user = userEvent.setup()
    renderSubscriptions()

    const pageTitle = screen.getByRole('heading', {
      name: 'Subscription Management',
    })
    const pageActions = pageTitle.parentElement?.parentElement
    expect(pageActions).not.toBeNull()

    await user.click(screen.getByRole('tab', { name: 'Add-on Packs' }))
    const createButton = within(pageActions as HTMLElement).getByRole(
      'button',
      { name: 'Create Pack' }
    )
    expect(createButton).toBeVisible()
    expect(screen.getAllByRole('button', { name: 'Create Pack' })).toHaveLength(
      1
    )

    await user.click(createButton)
    const drawer = await screen.findByRole('dialog', { name: 'Create Pack' })
    expect(drawer).toBeVisible()
    expect(drawer).toHaveAttribute('data-side', 'right')
  })
})
