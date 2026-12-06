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
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { createSubscriptionBill } from '@/features/bills/api'
import { getServiceCatalog } from '@/features/service-catalog/api'
import { defaultServiceDisplayConfig } from '@/features/service-catalog/lib/display-config'
import {
  getPublicPlans,
  getSelfSubscriptionFull,
} from '@/features/subscriptions/api'
import { getTopupInfo } from '@/features/wallet/api'
import { useAuthStore } from '@/stores/auth-store'

import { createTeam, getTeamSelf } from '../api'
import { TeamPlans } from '../index'

const navigateMock = vi.hoisted(() => vi.fn())

function renderCatalog() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <QueryClientProvider client={queryClient}>
      <TeamPlans />
    </QueryClientProvider>
  )
}

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => navigateMock,
}))

vi.mock('@/features/service-catalog/api', () => ({
  getServiceCatalog: vi.fn(),
}))

vi.mock('@/features/subscriptions/api', () => ({
  getPublicPlans: vi.fn(),
  getSelfSubscriptionFull: vi.fn(),
}))

vi.mock('@/features/wallet/api', () => ({
  getTopupInfo: vi.fn(),
}))

vi.mock('@/features/bills/api', () => ({
  createSubscriptionBill: vi.fn(),
}))

vi.mock('../api', () => ({
  createTeam: vi.fn(),
  getTeamSelf: vi.fn(),
}))

vi.mock('@/components/layout/components/public-header', () => ({
  PublicHeader: () => (
    <header>
      <nav aria-label='Public navigation' />
    </header>
  ),
}))

const personalPlan = {
  id: 8,
  title: 'Personal Pro',
  subtitle: 'For daily use',
  price_amount: 9,
  currency: 'USD',
  duration_unit: 'month' as const,
  duration_value: 1,
  custom_seconds: 0,
  total_amount: 100000,
  quota_reset_period: 'monthly' as const,
  quota_reset_custom_seconds: 0,
  display_config: {
    ...defaultServiceDisplayConfig('personal'),
    popular: true,
    usage_reference_price: 15,
    mode: 'preset_custom' as const,
    style: 'compact' as const,
    badge: 'Personal pick',
    description: 'Extra personal access',
    fields: ['quota'],
    highlights: ['Priority access'],
  },
}

const teamPlan = {
  id: 4,
  title: 'Starter Team',
  subtitle: 'For small teams',
  price_per_seat: 12,
  quota_per_seat: 100000,
  duration_months: 1,
  min_seats: 1,
  max_seats: 10,
  shared_pool_enabled: false,
  display_config: {
    ...defaultServiceDisplayConfig('team'),
    popular: true,
    usage_reference_price: 18,
  },
}

const subscriptionRecord = {
  plan: {
    id: personalPlan.id,
    title: personalPlan.title,
    subtitle: personalPlan.subtitle,
    price_amount: personalPlan.price_amount,
    currency: personalPlan.currency,
    duration_unit: personalPlan.duration_unit,
    duration_value: personalPlan.duration_value,
    custom_seconds: personalPlan.custom_seconds,
    quota_reset_period: personalPlan.quota_reset_period,
    quota_reset_custom_seconds: personalPlan.quota_reset_custom_seconds,
    enabled: true,
    sort_order: 0,
    max_purchase_per_user: 0,
    total_amount: personalPlan.total_amount,
    allow_balance_pay: true,
    allow_wallet_overflow: true,
    stripe_price_id: '',
    creem_product_id: '',
    waffo_pancake_product_id: '',
  },
}

describe('subscription service catalog', () => {
  beforeEach(() => {
    navigateMock.mockClear()
    useAuthStore.getState().auth.setUser({
      id: 1,
      username: 'buyer',
      role: 1,
      quota: 1000000,
    })
    vi.mocked(getServiceCatalog).mockResolvedValue({
      success: true,
      data: {
        personal_subscriptions: [personalPlan],
        team_services: [teamPlan],
        marketing_display: {
          enabled: true,
          modules: ['savings', 'highlights'],
        },
      },
    })
    vi.mocked(getPublicPlans).mockResolvedValue({
      success: true,
      data: [subscriptionRecord],
    })
    vi.mocked(getSelfSubscriptionFull).mockResolvedValue({
      success: true,
      data: {
        billing_preference: 'subscription_first',
        subscriptions: [],
        all_subscriptions: [],
      },
    })
    vi.mocked(getTopupInfo).mockResolvedValue({
      success: true,
      data: {
        enable_online_topup: false,
        enable_stripe_topup: false,
        enable_creem_topup: false,
        enable_waffo_pancake_topup: false,
        pay_methods: [],
        min_topup: 0,
        stripe_min_topup: 0,
        amount_options: [],
        discount: {},
      },
    })
    vi.mocked(createSubscriptionBill).mockResolvedValue({
      success: true,
      data: { trade_no: 'BILLTEST1' },
    })
    vi.mocked(getTeamSelf).mockResolvedValue({
      success: true,
      data: { team: null, member: null, subscription: null, quota: null },
    })
    vi.mocked(createTeam).mockResolvedValue({
      success: true,
      data: { id: 2, name: 'My team', status: 'active' },
    })
  })

  it('groups personal subscriptions and team services under their own headings', async () => {
    renderCatalog()

    expect(
      screen.getByRole('navigation', { name: 'Public navigation' })
    ).toBeVisible()
    expect(
      await screen.findByRole('heading', { name: 'Personal Subscriptions' })
    ).toBeVisible()
    expect(screen.getByRole('heading', { name: 'Team Services' })).toBeVisible()
    expect(screen.getByRole('heading', { name: 'Personal Pro' })).toBeVisible()
    expect(screen.getByRole('heading', { name: 'Starter Team' })).toBeVisible()
  })

  it('shows the calculated savings and popular labels', async () => {
    renderCatalog()

    expect(await screen.findByText(/Save .*40%/)).toBeVisible()
    expect(screen.getAllByText('Most Popular')).toHaveLength(2)
    expect(screen.getAllByText(/Save /)).toHaveLength(2)
    expect(screen.getByText('Priority access')).toBeVisible()
  })

  it('keeps popular labels and hides marketing when every module is off', async () => {
    vi.mocked(getServiceCatalog).mockResolvedValueOnce({
      success: true,
      data: {
        personal_subscriptions: [personalPlan],
        team_services: [],
        marketing_display: { enabled: true, modules: [] },
      },
    })

    renderCatalog()
    expect(await screen.findByText('Most Popular')).toBeVisible()
    expect(screen.queryByText(/Save .*40%/)).not.toBeInTheDocument()
    expect(screen.queryByText('Priority access')).not.toBeInTheDocument()
  })

  it('hides savings without a better reference price or for unlimited plans', async () => {
    const plansWithoutSavings = [
      {
        ...personalPlan,
        id: 9,
        title: 'Unlimited Plan',
        total_amount: 0,
      },
      {
        ...personalPlan,
        id: 10,
        title: 'Lower Reference Plan',
        display_config: {
          ...personalPlan.display_config,
          usage_reference_price: 8,
        },
      },
      {
        ...personalPlan,
        id: 11,
        title: 'No Reference Plan',
        display_config: {
          ...personalPlan.display_config,
          usage_reference_price: 0,
        },
      },
    ]
    vi.mocked(getServiceCatalog).mockResolvedValueOnce({
      success: true,
      data: {
        personal_subscriptions: plansWithoutSavings,
        team_services: [],
        marketing_display: { enabled: true, modules: ['savings'] },
      },
    })

    renderCatalog()

    expect(
      await screen.findByRole('heading', { name: 'Unlimited Plan' })
    ).toBeVisible()
    expect(
      screen.getByRole('heading', { name: 'Lower Reference Plan' })
    ).toBeVisible()
    expect(
      screen.getByRole('heading', { name: 'No Reference Plan' })
    ).toBeVisible()
    expect(screen.queryByText(/Save /)).not.toBeInTheDocument()
  })

  it('renders custom display content and keeps legacy plans on the standard card', async () => {
    renderCatalog()

    const personalSection = await screen.findByRole('region', {
      name: 'Personal Subscriptions',
    })
    expect(
      await within(personalSection).findByText('Personal pick')
    ).toBeVisible()
    expect(within(personalSection).getByText('Priority access')).toBeVisible()
    expect(
      within(personalSection).queryByText('Quota reset period')
    ).not.toBeInTheDocument()
    const teamSection = await screen.findByRole('region', {
      name: 'Team Services',
    })
    expect(
      await within(teamSection).findByRole('heading', { name: 'Starter Team' })
    ).toBeVisible()
    expect(
      teamSection.querySelector('[data-service-style="standard"]')
    ).not.toBeNull()
  })

  it('creates a personal subscription bill and opens its detail page', async () => {
    const user = userEvent.setup()
    renderCatalog()

    const section = await screen.findByRole('region', {
      name: 'Personal Subscriptions',
    })
    await user.click(
      within(section).getByRole('button', { name: 'Subscribe Now' })
    )

    await waitFor(() =>
      expect(navigateMock).toHaveBeenCalledWith({
        to: '/bills/$billId',
        params: { billId: 'BILLTEST1' },
      })
    )
    expect(createSubscriptionBill).toHaveBeenCalledOnce()
  })

  it('keeps the catalog public and redirects guests when they try to buy', async () => {
    const user = userEvent.setup()
    useAuthStore.getState().auth.setUser(null)
    renderCatalog()

    const section = await screen.findByRole('region', {
      name: 'Personal Subscriptions',
    })
    await user.click(
      within(section).getByRole('button', { name: 'Subscribe Now' })
    )

    expect(navigateMock).toHaveBeenCalledWith({
      href: '/sign-in?redirect=%2Fteam-plans',
    })
    expect(getPublicPlans).not.toHaveBeenCalled()
  })

  it('opens the existing team-seat purchase flow from its catalog entry', async () => {
    const user = userEvent.setup()
    renderCatalog()

    const section = await screen.findByRole('region', { name: 'Team Services' })
    await user.click(
      within(section).getByRole('button', { name: 'Subscribe Now' })
    )

    expect(
      await screen.findByRole('heading', { name: 'Purchase Team Seats' })
    ).toBeVisible()
    expect(await screen.findByLabelText('Team Name')).toBeVisible()
    expect(getTeamSelf).toHaveBeenCalledOnce()
  })

  it('shows the empty state when neither category has a published service', async () => {
    vi.mocked(getServiceCatalog).mockResolvedValue({
      success: true,
      data: { personal_subscriptions: [], team_services: [] },
    })
    renderCatalog()

    expect(
      await screen.findByText(
        'Subscription services have not been published yet'
      )
    ).toBeVisible()
  })
})
