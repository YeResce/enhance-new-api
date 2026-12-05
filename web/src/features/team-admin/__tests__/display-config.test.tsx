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
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createRef, type ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { getModels } from '@/features/models/api'
import { defaultServiceDisplayConfig } from '@/features/service-catalog/lib/display-config'

import {
  createAdminTeamPlan,
  getAdminTeamPlans,
  updateAdminTeamPlan,
} from '../api'
import {
  TeamPlansAdmin,
  type TeamPlansAdminHandle,
} from '../components/team-plans-admin'

vi.mock('../api', () => ({
  getAdminTeamPlans: vi.fn(),
  updateAdminTeamPlan: vi.fn(),
  createAdminTeamPlan: vi.fn(),
  patchAdminTeamPlanStatus: vi.fn(),
}))

vi.mock('@/features/users/api', () => ({
  getGroups: vi.fn().mockResolvedValue({
    success: true,
    data: ['default', 'vip'],
  }),
}))

vi.mock('@/features/models/api', () => ({
  getModels: vi.fn(),
}))

function renderWithQueryClient(ui: ReactNode) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>
  )
}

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
  group_ratios: '{"retired":0.5}',
  model_ratios: '{}',
  allowed_models: '["claude-*"]',
  release_threshold: 1000000,
  max_keys_per_member: 20,
  enabled: true,
  sort_order: 0,
}

describe('team service display settings', () => {
  beforeEach(() => {
    vi.mocked(getModels).mockImplementation(async (params) => {
      const page = params?.p ?? 1
      const shared = {
        status: 1,
        sync_official: 1,
        created_time: 0,
        updated_time: 0,
      }
      return {
        success: true,
        data: {
          items:
            page === 1
              ? [
                  {
                    ...shared,
                    id: 1,
                    model_name: 'default-model',
                    name_rule: 0,
                    enable_groups: ['default'],
                  },
                ]
              : [
                  {
                    ...shared,
                    id: 2,
                    model_name: 'vip-model',
                    name_rule: 0,
                    enable_groups: ['vip'],
                  },
                  {
                    ...shared,
                    id: 3,
                    model_name: 'other-model',
                    name_rule: 0,
                    enable_groups: ['other'],
                  },
                ],
          total: 101,
          page,
          page_size: 100,
        },
      }
    })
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
    renderWithQueryClient(<TeamPlansAdmin />)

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
    expect(payload.group_ratios).toBe('{"retired":0.5}')
    expect(payload.allowed_models).toBe('["claude-*"]')
    expect(JSON.parse(payload.display_config || '{}')).toMatchObject({
      mode: 'preset_custom',
      description: 'A custom team service description',
    })
  })

  it('creates a plan using the selected groups, ratios, and group models', async () => {
    const user = userEvent.setup()
    const ref = createRef<TeamPlansAdminHandle>()
    vi.mocked(createAdminTeamPlan).mockResolvedValue({
      success: true,
      data: plan,
    })
    renderWithQueryClient(<TeamPlansAdmin ref={ref} />)

    act(() => ref.current?.openCreateDrawer())
    await user.type(await screen.findByLabelText('Name'), 'New team plan')
    const groupPicker = await screen.findByRole('combobox', {
      name: 'Select a group',
    })
    await user.click(groupPicker)
    await user.click(await screen.findByRole('option', { name: 'vip' }))

    const groupSearch = screen.getByRole('textbox', {
      name: 'Search group names...',
    })
    await user.type(groupSearch, 'vip')
    expect(
      screen.queryByRole('spinbutton', { name: 'Ratio default' })
    ).not.toBeInTheDocument()
    const ratio = await screen.findByRole('spinbutton', { name: 'Ratio vip' })
    await user.clear(ratio)
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
    await user.type(ratio, '0')

    await waitFor(() => {
      expect(getModels).toHaveBeenCalledWith({
        include_channel_models: true,
        p: 2,
        page_size: 100,
      })
    })
    const modelPicker = screen.getByRole('combobox', {
      name: 'Select models (empty for allow all)',
    })
    await user.click(modelPicker)
    expect(
      await screen.findByRole('option', { name: 'vip-model' })
    ).toBeVisible()
    expect(screen.queryByRole('option', { name: 'other-model' })).toBeNull()
    await user.click(screen.getByRole('option', { name: 'vip-model' }))
    await user.keyboard('{Escape}')
    await user.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(createAdminTeamPlan).toHaveBeenCalledOnce())
    const payload = vi.mocked(createAdminTeamPlan).mock.calls[0][0]
    expect(JSON.parse(payload.group_ratios || '{}')).toEqual({
      default: 1,
      vip: 0,
    })
    expect(JSON.parse(payload.allowed_models || '[]')).toEqual(['vip-model'])
    expect(getModels).toHaveBeenCalledWith({
      include_channel_models: true,
      p: 1,
      page_size: 100,
    })
  })
})
