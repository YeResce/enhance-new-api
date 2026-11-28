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
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createInstance } from 'i18next'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { beforeEach, expect, it, vi } from 'vitest'

import en from '@/i18n/locales/en.json'
import { api } from '@/lib/api'

import { BillPaymentPanel } from '../components/bill-payment-panel'
import type { BillDetail } from '../types'

const i18n = createInstance()

const pendingBill: BillDetail = {
  trade_no: 'BILLSUB1-pending',
  kind: 'subscription',
  status: 'pending',
  money: 9.99,
  amount: 0,
  credit_quota: 0,
  payment_method: '',
  payment_provider: '',
  create_time: 1,
  complete_time: 0,
  user_id: 1,
  plan_id: 2,
  plan_title: 'Pro',
  payable: true,
  allow_balance_pay: true,
  purchase_limit_reached: false,
  balance_cost: 4_995_000,
  expires_at: Math.floor(Date.now() / 1000) + 600,
  plan: {
    id: 2,
    title: 'Pro',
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
  },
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

function renderPanel(overrides: {
  bill?: BillDetail
  userQuota?: number
  onChanged?: () => void | Promise<void>
}) {
  return render(
    <I18nextProvider i18n={i18n}>
      <BillPaymentPanel
        bill={overrides.bill ?? pendingBill}
        topupInfo={null}
        userQuota={overrides.userQuota ?? 10_000_000}
        onChanged={overrides.onChanged ?? vi.fn()}
      />
    </I18nextProvider>
  )
}

it('confirms a balance payment and notifies the page', async () => {
  const post = vi.spyOn(api, 'post').mockResolvedValue({
    data: { success: true, data: { kind: 'completed' } },
  })
  const onChanged = vi.fn()
  const user = userEvent.setup()

  renderPanel({ onChanged })
  await user.click(screen.getByRole('button', { name: 'Pay with Balance' }))

  await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1))
  expect(post.mock.calls[0][0]).toBe('/api/bill/BILLSUB1-pending/pay')
  expect(post.mock.calls[0][1]).toEqual({
    method: 'balance',
    payment_method: undefined,
  })
})

it('shows the payment deadline and a countdown', () => {
  renderPanel({})

  expect(screen.getByText(/Pay before /)).toBeVisible()
  expect(screen.getByText(/^\d{2}:\d{2}$/)).toBeVisible()
  expect(screen.getByRole('button', { name: 'Cancel bill' })).toBeEnabled()
})

it('cancels the bill after confirmation', async () => {
  const post = vi.spyOn(api, 'post').mockResolvedValue({
    data: { success: true },
  })
  const onChanged = vi.fn()
  const user = userEvent.setup()

  renderPanel({ onChanged })
  await user.click(screen.getByRole('button', { name: 'Cancel bill' }))
  await user.click(await screen.findByRole('button', { name: 'Confirm' }))

  await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1))
  expect(post.mock.calls[0][0]).toBe('/api/bill/BILLSUB1-pending/cancel')
})

it('disables payment once the payment window has elapsed', () => {
  renderPanel({
    bill: {
      ...pendingBill,
      expires_at: Math.floor(Date.now() / 1000) - 1,
    },
  })

  expect(
    screen.getByRole('button', { name: 'Pay with Balance' })
  ).toBeDisabled()
  expect(
    screen.getByText('This bill has expired. Please create a new one.')
  ).toBeVisible()
  expect(
    screen.queryByRole('button', { name: 'Cancel bill' })
  ).not.toBeInTheDocument()
})

it('disables balance payment when the wallet balance is insufficient', () => {
  renderPanel({ userQuota: 100 })

  expect(
    screen.getByRole('button', { name: 'Pay with Balance' })
  ).toBeDisabled()
  expect(screen.getByText('Insufficient balance')).toBeVisible()
})

it('disables balance payment for plans that do not allow balance redemption', () => {
  renderPanel({
    bill: { ...pendingBill, allow_balance_pay: false },
  })

  expect(
    screen.getByRole('button', { name: 'Pay with Balance' })
  ).toBeDisabled()
  expect(
    screen.getByText('This plan does not allow balance redemption')
  ).toBeVisible()
})

it('starts the stored top-up checkout only after the user continues', async () => {
  const post = vi.spyOn(api, 'post').mockResolvedValue({
    data: {
      success: true,
      data: { kind: 'redirect', url: 'https://pay.example.com', new_tab: true },
    },
  })
  const user = userEvent.setup()

  renderPanel({
    bill: {
      ...pendingBill,
      kind: 'wallet_topup',
      plan: undefined,
      plan_id: 0,
      money: 20,
      payment_method: 'stripe',
      payment_provider: 'stripe',
    },
  })

  expect(screen.getByText('Stripe')).toBeVisible()
  expect(post).not.toHaveBeenCalled()

  await user.click(screen.getByRole('button', { name: 'Continue to Payment' }))

  await waitFor(() =>
    expect(post.mock.calls[0][0]).toBe('/api/bill/BILLSUB1-pending/pay')
  )
  expect(post.mock.calls[0][1]).toEqual({
    method: 'topup',
    payment_method: undefined,
  })
})

it('pays a pending team bill with the wallet balance', async () => {
  const post = vi.spyOn(api, 'post').mockResolvedValue({
    data: { success: true, data: { kind: 'completed' } },
  })
  const onChanged = vi.fn()
  const user = userEvent.setup()

  renderPanel({
    onChanged,
    userQuota: 30_000_000,
    bill: {
      ...pendingBill,
      kind: 'team',
      plan: undefined,
      plan_id: 0,
      money: 48,
      balance_cost: 24_000_000,
      team_id: 1,
      team_name: 'Test Team',
      team_action: 'seat',
      seats: 4,
    },
  })

  await user.click(screen.getByRole('button', { name: 'Pay with Balance' }))

  await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1))
  expect(post.mock.calls[0][0]).toBe('/api/bill/BILLSUB1-pending/pay')
  expect(post.mock.calls[0][1]).toEqual({
    method: 'balance',
    payment_method: undefined,
  })
})
