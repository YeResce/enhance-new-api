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
import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { getTeamPlans } from '../api'
import { TeamPlans } from '../index'

vi.mock('../api', () => ({
  getTeamPlans: vi.fn(),
}))

vi.mock('../components/team-plan-purchase-dialog', () => ({
  TeamPlanPurchaseDialog: () => null,
}))

vi.mock('@/components/layout/components/public-header', () => ({
  PublicHeader: () => (
    <header>
      <nav aria-label='Public navigation' />
    </header>
  ),
}))

const plan = {
  id: 1,
  title: 'Starter Team',
  subtitle: 'For small teams',
  price_per_seat: 12,
  quota_per_seat: 100000,
  duration_months: 1,
  min_seats: 1,
  max_seats: 10,
  shared_pool_enabled: false,
  group_ratios: '{"default":1}',
  allowed_models: '',
  release_threshold: 1000000,
  max_keys_per_member: 20,
  enabled: true,
  sort_order: 0,
}

describe('team plan marketplace layout', () => {
  beforeEach(() => {
    vi.mocked(getTeamPlans).mockResolvedValue({
      success: true,
      data: [plan],
    })
  })

  it('renders the plan catalog under public navigation', async () => {
    render(<TeamPlans />)

    expect(
      screen.getByRole('navigation', { name: 'Public navigation' })
    ).toBeVisible()
  })

  it('shows the catalog under one page heading with its description', async () => {
    render(<TeamPlans />)

    expect(
      await screen.findByRole('heading', { name: 'Starter Team' })
    ).toBeVisible()
    expect(
      screen.getAllByRole('heading', { name: 'Subscription Services' })
    ).toHaveLength(1)
    expect(
      screen.getByText(
        'Teams get their own quota account, keys and usage, isolated from the personal wallet'
      )
    ).toBeVisible()
  })
})
