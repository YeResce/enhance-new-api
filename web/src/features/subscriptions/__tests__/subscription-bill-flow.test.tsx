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
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createInstance } from 'i18next'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { TooltipProvider } from '@/components/ui/tooltip'
import { MySubscriptions } from '@/features/subscriptions/my-subscriptions'
import en from '@/i18n/locales/en.json'
import { api } from '@/lib/api'

const i18n = createInstance()

const plan = {
  id: 42,
  title: 'Pro Plan',
  total_amount: 5_000_000,
}

const activeSubscription = {
  id: 77,
  plan_id: plan.id,
  status: 'active',
  end_time: Math.floor(Date.now() / 1000) + 7 * 86400,
  amount_total: plan.total_amount,
  amount_used: 500_000,
  next_reset_time: 0,
}

const expiredSubscription = {
  id: 78,
  plan_id: plan.id,
  status: 'expired',
  end_time: Math.floor(Date.now() / 1000) - 86400,
  amount_total: plan.total_amount,
  amount_used: plan.total_amount,
  next_reset_time: 0,
}

beforeEach(async () => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  await i18n.use(initReactI18next).init({
    lng: 'en',
    fallbackLng: 'en',
    nsSeparator: false,
    resources: { en },
    interpolation: { escapeValue: false },
  })
})

afterEach(() => {
  vi.restoreAllMocks()
})

async function renderPage() {
  const rootRoute = createRootRoute({ component: () => <Outlet /> })
  const indexRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/',
    component: () => (
      <I18nextProvider i18n={i18n}>
        <TooltipProvider>
          <MySubscriptions />
        </TooltipProvider>
      </I18nextProvider>
    ),
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([indexRoute]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  })
  await router.load()
  render(<RouterProvider router={router} />)
}

it('shows active subscriptions without exposing plan purchases', async () => {
  vi.spyOn(api, 'get').mockImplementation(async (url) => {
    if (url === '/api/subscription/plans') {
      return { data: { success: true, data: [{ plan }] } }
    }
    if (url === '/api/subscription/self') {
      return {
        data: {
          success: true,
          data: {
            billing_preference: 'subscription_first',
            subscriptions: [{ subscription: activeSubscription }],
            all_subscriptions: [
              { subscription: activeSubscription },
              { subscription: expiredSubscription },
            ],
          },
        },
      }
    }
    return { data: { success: true, data: null } }
  })
  await renderPage()
  const active = await screen.findByRole('tabpanel', { name: 'Active (1)' })
  expect(
    within(active).getByRole('heading', { name: 'Pro Plan' })
  ).toBeVisible()
  expect(within(active).getByText('Subscription #77')).toBeVisible()
  const remaining = within(active).getByText('Remaining quota')
  const expiration = within(active).getByText('Expires at')
  expect(remaining.compareDocumentPosition(expiration)).toBe(
    Node.DOCUMENT_POSITION_FOLLOWING
  )
  expect(
    within(active).getByRole('progressbar', { name: 'Quota used' })
  ).toHaveAttribute('aria-valuenow', '10')
  expect(
    screen.getByRole('heading', { name: 'Subscription Management' })
  ).toBeVisible()
  expect(screen.getByText('Subscriptions')).toBeVisible()
  expect(screen.getByText('Subscription Billing Preference')).toBeVisible()
  expect(within(active).getByText('Active')).toBeVisible()
  expect(screen.getByRole('tab', { name: 'Active (1)' })).toHaveAttribute(
    'aria-selected',
    'true'
  )
  expect(screen.queryByText('Subscription #78')).not.toBeInTheDocument()
  const user = userEvent.setup()
  screen.getByRole('tab', { name: 'Active (1)' }).focus()
  await user.keyboard('{ArrowRight}{Enter}')
  const history = await screen.findByRole('tabpanel', { name: 'History (1)' })
  expect(within(history).getByText('Subscription #78')).toBeVisible()
  expect(within(history).getByText('Expired')).toBeVisible()
  expect(within(history).queryByRole('progressbar')).not.toBeInTheDocument()
  expect(screen.queryByText('Subscription #77')).not.toBeInTheDocument()
  expect(screen.queryByText('Subscription Plans')).not.toBeInTheDocument()
  expect(
    screen.queryByRole('button', { name: 'Subscribe Now' })
  ).not.toBeInTheDocument()
})

it('shows the empty subscription state without a plan purchase entry', async () => {
  vi.spyOn(api, 'get').mockImplementation(async (url) => {
    if (url === '/api/subscription/plans') {
      return { data: { success: true, data: [] } }
    }
    if (url === '/api/subscription/self') {
      return {
        data: {
          success: true,
          data: {
            billing_preference: 'subscription_first',
            subscriptions: [],
            all_subscriptions: [],
          },
        },
      }
    }
    return { data: { success: true, data: null } }
  })

  await renderPage()

  expect(await screen.findByText('No active subscription')).toBeVisible()
  expect(screen.getByText('Subscription Billing Preference')).toBeVisible()
  const preference = screen.getByRole('combobox', {
    name: 'Subscription Billing Preference',
  })
  expect(preference).toHaveAccessibleDescription(
    /Wallet will be used automatically/
  )
  await userEvent.click(preference)
  expect(
    screen.queryByRole('option', { name: 'Independent Billing' })
  ).not.toBeInTheDocument()
  expect(
    screen.getByRole('option', { name: /Subscription Only/ })
  ).toHaveAttribute('aria-disabled', 'true')
  expect(
    screen.getByRole('option', { name: 'Wallet Only' })
  ).not.toHaveAttribute('aria-disabled', 'true')
  expect(screen.queryByText('No plans available')).not.toBeInTheDocument()
  expect(
    screen.queryByText('Subscribe to a plan for model access')
  ).not.toBeInTheDocument()
})

it('retries a failed subscription load and shows an unlimited plan without a usage bar', async () => {
  const get = vi.spyOn(api, 'get').mockImplementation(async (url) => {
    if (url === '/api/subscription/plans') {
      return { data: { success: true, data: [] } }
    }
    return { data: { success: false, message: 'Request failed' } }
  })

  await renderPage()
  const retry = await screen.findByRole('button', { name: 'Retry' })
  expect(screen.queryByText('No active subscription')).not.toBeInTheDocument()

  const subscription = { ...activeSubscription, amount_total: 0 }
  get.mockResolvedValueOnce({
    data: {
      success: true,
      data: {
        billing_preference: 'wallet_only',
        subscriptions: [{ subscription }],
        all_subscriptions: [{ subscription }],
      },
    },
  })
  await userEvent.click(retry)

  const active = await screen.findByRole('tabpanel', { name: 'Active (1)' })
  expect(
    within(active).getByRole('heading', { name: 'Subscription #77' })
  ).toBeVisible()
  expect(within(active).getByText('Unlimited')).toBeVisible()
  expect(within(active).queryByRole('progressbar')).not.toBeInTheDocument()
  expect(
    screen.getByRole('combobox', { name: 'Subscription Billing Preference' })
  ).toHaveTextContent('Wallet Only')
})

it('keeps the saved billing preference when an update is rejected', async () => {
  vi.spyOn(api, 'get').mockImplementation(async (url) => ({
    data: {
      success: true,
      data:
        url === '/api/subscription/plans'
          ? []
          : {
              billing_preference: 'subscription_first',
              subscriptions: [{ subscription: activeSubscription }],
              all_subscriptions: [{ subscription: activeSubscription }],
            },
    },
  }))
  const put = vi.spyOn(api, 'put').mockResolvedValue({
    data: { success: false, message: 'Update failed' },
  })
  await renderPage()
  const preference = await screen.findByRole('combobox', {
    name: 'Subscription Billing Preference',
  })
  const user = userEvent.setup()
  preference.focus()
  await user.keyboard('{Enter}')
  await user.click(await screen.findByRole('option', { name: 'Wallet Only' }))
  expect(put).toHaveBeenCalledExactlyOnceWith(
    '/api/subscription/self/preference',
    {
      billing_preference: 'wallet_only',
    }
  )
  await waitFor(() =>
    expect(preference).toHaveTextContent('Subscription First')
  )
})

it('shows subscription key actions after confirming independent billing', async () => {
  vi.spyOn(api, 'get').mockImplementation(async (url) => ({
    data: {
      success: true,
      data:
        url === '/api/subscription/plans'
          ? []
          : {
              billing_preference: 'wallet_only',
              independent_billing_enabled: true,
              subscriptions: [{ subscription: activeSubscription }],
              all_subscriptions: [{ subscription: activeSubscription }],
            },
    },
  }))
  const tokens = [{ id: 8, name: 'Personal key', status: 1 }]
  const put = vi
    .spyOn(api, 'put')
    .mockResolvedValueOnce({
      data: { success: true, data: { confirmation_required: true, tokens } },
    })
    .mockResolvedValueOnce({
      data: {
        success: true,
        data: { billing_preference: 'subscription_independent' },
      },
    })
  await renderPage()
  const user = userEvent.setup()
  await user.click(
    await screen.findByRole('combobox', {
      name: 'Subscription Billing Preference',
    })
  )
  await user.click(
    await screen.findByRole('option', { name: 'Independent Billing' })
  )
  const dialog = await screen.findByRole('alertdialog')
  expect(within(dialog).getByText('Personal key')).toBeVisible()
  await user.click(within(dialog).getByRole('button', { name: 'Continue' }))
  expect(put).toHaveBeenLastCalledWith('/api/subscription/self/preference', {
    billing_preference: 'subscription_independent',
    confirmed_tokens: tokens,
  })
  expect(
    await screen.findByRole('button', { name: 'Copy subscription API key' })
  ).toBeVisible()
  expect(
    screen.getByRole('button', { name: 'Reset subscription API key' })
  ).toBeVisible()
})
