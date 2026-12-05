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
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'

import { getAdminTeamPacks } from '../api'
import { TeamPacksAdmin } from '../components/team-packs-admin'
import { TeamPlansAdmin } from '../components/team-plans-admin'
import { TeamTeamsAdmin } from '../components/team-teams-admin'

vi.mock('../api', () => ({
  getAdminTeamPacks: vi.fn().mockResolvedValue({ success: true, data: [] }),
  getAdminTeamPlans: vi.fn().mockResolvedValue({ success: true, data: [] }),
  getAdminTeams: vi.fn().mockResolvedValue({
    success: true,
    data: { items: [], total: 0 },
  }),
  createAdminTeamPack: vi.fn(),
  deleteAdminTeamPack: vi.fn(),
  updateAdminTeamPack: vi.fn(),
  createAdminTeamPlan: vi.fn(),
  patchAdminTeamPlanStatus: vi.fn(),
  updateAdminTeamPlan: vi.fn(),
  adjustTeamQuota: vi.fn(),
  getTeamLedger: vi.fn(),
  invalidateTeamSubscription: vi.fn(),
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

function renderWithQueryClient(ui: ReactNode) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>
  )
}

describe('team subscription admin tables', () => {
  it('renders subscription services as a full-page table', async () => {
    renderWithQueryClient(<TeamPlansAdmin />)

    expect(
      await screen.findByRole('columnheader', { name: 'Name' })
    ).toBeVisible()
    expect(
      screen.queryByText(
        'Absolute group ratios apply to team keys; configure them carefully'
      )
    ).not.toBeInTheDocument()
  })

  it('renders add-on packs as a full-page table', async () => {
    render(<TeamPacksAdmin />)

    expect(
      await screen.findByRole('columnheader', { name: 'Amount' })
    ).toBeVisible()
    expect(
      screen.queryByText('Add-on packs are permanent and non-refundable')
    ).not.toBeInTheDocument()
  })

  it('opens an add-on pack editor from the right side', async () => {
    vi.mocked(getAdminTeamPacks).mockResolvedValue({
      success: true,
      data: [
        {
          id: 1,
          name: 'Extra quota',
          description: '',
          price: 5,
          quota: 100000,
          enabled: true,
          sort_order: 0,
        },
      ],
    })
    const user = userEvent.setup()
    render(<TeamPacksAdmin />)

    await user.click(await screen.findByRole('button', { name: 'Edit' }))

    expect(
      await screen.findByRole('dialog', { name: 'Edit Pack' })
    ).toHaveAttribute('data-side', 'right')
  })

  it('renders teams as a full-page table with server pagination', async () => {
    render(<TeamTeamsAdmin />)

    expect(
      await screen.findByRole('columnheader', { name: 'Owner ID' })
    ).toBeVisible()
    expect(screen.getByRole('columnheader', { name: 'Team' })).toBeVisible()
    expect(
      screen.queryByText(
        'Quota adjustments require a reason and are audited (§12)'
      )
    ).not.toBeInTheDocument()
  })
})
