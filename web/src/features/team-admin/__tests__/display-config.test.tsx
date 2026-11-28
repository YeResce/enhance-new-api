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
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { defaultServiceDisplayConfig } from '@/features/service-catalog/lib/display-config'

import { getAdminTeamPlans, updateAdminTeamPlan } from '../api'
import { TeamPlansAdmin } from '../components/team-plans-admin'

vi.mock('../api', () => ({
  getAdminTeamPlans: vi.fn(),
  updateAdminTeamPlan: vi.fn(),
  createAdminTeamPlan: vi.fn(),
  patchAdminTeamPlanStatus: vi.fn(),
}))

const plan = {
  id: 7,
  title: 'Team plan',
  subtitle: 'Small teams',
  display_config: JSON.stringify(defaultServiceDisplayConfig('team')),
  price_per_seat: 5,
  quota_per_seat: 100000,
  duration_months: 1,
  min_seats: 1,
  max_seats: 6,
  shared_pool_enabled: false,
  group_ratios: '{}',
  model_ratios: '{}',
  allowed_models: '[]',
  release_threshold: 1000000,
  max_keys_per_member: 20,
  enabled: true,
  sort_order: 0,
}

describe('team service display settings', () => {
  beforeEach(() => {
    vi.mocked(getAdminTeamPlans).mockResolvedValue({
      success: true,
      data: [plan],
    })
    vi.mocked(updateAdminTeamPlan).mockResolvedValue({
      success: true,
      data: plan,
    })
  })

  it('previews and saves a preset with custom service content', async () => {
    const user = userEvent.setup()
    render(<TeamPlansAdmin />)

    await user.click(await screen.findByRole('button', { name: 'Edit' }))
    expect(
      await screen.findByRole('dialog', { name: 'Edit Subscription Service' })
    ).toHaveAttribute('data-side', 'right')
    const modeSelect = await screen.findByLabelText('Display mode')
    await user.click(modeSelect)
    await user.click(
      screen.getByRole('option', { name: 'Preset with custom content' })
    )

    const description = screen.getByLabelText('Description')
    await user.type(description, 'A custom team service description')
    expect(
      screen.getAllByText('A custom team service description')
    ).toHaveLength(2)

    await user.click(screen.getByRole('button', { name: 'Save' }))

    expect(updateAdminTeamPlan).toHaveBeenCalledOnce()
    const payload = vi.mocked(updateAdminTeamPlan).mock.calls[0][1]
    expect(payload.display_config).toBeDefined()
    expect(JSON.parse(payload.display_config || '{}')).toMatchObject({
      mode: 'preset_custom',
      description: 'A custom team service description',
    })
  })
})
