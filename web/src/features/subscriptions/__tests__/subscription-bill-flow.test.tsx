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
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createInstance } from 'i18next'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { beforeEach, expect, it, vi } from 'vitest'

import { TooltipProvider } from '@/components/ui/tooltip'
import { SubscriptionPlansCard } from '@/features/wallet/components/subscription-plans-card'
import en from '@/i18n/locales/en.json'
import { api } from '@/lib/api'

const i18n = createInstance()

const plan = {
  id: 42,
  title: 'Pro Plan',
  subtitle: '',
  price_amount: 9.99,
  currency: 'USD',
  duration_unit: 'month',
  duration_value: 1,
  quota_reset_period: 'never',
  enabled: true,
  sort_order: 0,
  allow_balance_pay: true,
  allow_wallet_overflow: true,
  max_purchase_per_user: 0,
  total_amount: 5_000_000,
}

beforeEach(async () => {
  await i18n.use(initReactI18next).init({
    lng: 'en',
    fallbackLng: 'en',
    nsSeparator: false,
    resources: { en },
    interpolation: { escapeValue: false },
  })
})

function BillMarker() {
  return <div>BILL PAGE</div>
}

async function renderCard() {
  const rootRoute = createRootRoute({ component: () => <Outlet /> })
  const indexRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/',
    component: () => (
      <I18nextProvider i18n={i18n}>
        <TooltipProvider>
          <SubscriptionPlansCard />
        </TooltipProvider>
      </I18nextProvider>
    ),
  })
  const billRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/bills/$billId',
    component: BillMarker,
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([indexRoute, billRoute]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  })
  await router.load()
  render(<RouterProvider router={router} />)
}

it('creates a subscription bill and navigates to its detail page', async () => {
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
            subscriptions: [],
            all_subscriptions: [],
          },
        },
      }
    }
    return { data: { success: true, data: null } }
  })
  const post = vi.spyOn(api, 'post').mockResolvedValue({
    data: { success: true, data: { trade_no: 'BILLSUB42' } },
  })

  const user = userEvent.setup()
  await renderCard()
  await user.click(await screen.findByRole('button', { name: 'Subscribe Now' }))

  await waitFor(() => expect(post).toHaveBeenCalled())
  expect(post.mock.calls[0][0]).toBe('/api/bill')
  expect(post.mock.calls[0][1]).toEqual({ plan_id: 42 })
  expect(await screen.findByText('BILL PAGE')).toBeVisible()
})
