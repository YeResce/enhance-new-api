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
import { act, render, screen } from '@testing-library/react'
import { createInstance } from 'i18next'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { beforeEach, expect, it } from 'vitest'

import en from '@/i18n/locales/en.json'
import zh from '@/i18n/locales/zh.json'

import { BillSummaryCard } from '../components/bill-summary-card'
import type { BillDetail } from '../types'

const i18n = createInstance()

const subscriptionBill: BillDetail = {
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
  expires_at: 0,
}

beforeEach(async () => {
  await i18n.use(initReactI18next).init({
    lng: 'zh',
    fallbackLng: false,
    nsSeparator: false,
    resources: { en, zh },
    interpolation: { escapeValue: false },
  })
})

it('translates the bill type and status and updates them when the language changes', async () => {
  render(
    <I18nextProvider i18n={i18n}>
      <BillSummaryCard bill={subscriptionBill} />
    </I18nextProvider>
  )

  expect(screen.getByText('订阅')).toBeVisible()
  expect(screen.getByText('待确认')).toBeVisible()

  await act(() => i18n.changeLanguage('en'))

  expect(screen.getByText('Subscription')).toBeVisible()
  expect(screen.getByText('Pending')).toBeVisible()
})

it('shows the credited quota for a successful wallet top-up', () => {
  const topUpBill: BillDetail = {
    ...subscriptionBill,
    trade_no: 'RE-1',
    kind: 'wallet_topup',
    status: 'success',
    amount: 20,
    credit_quota: 10_000_000,
    payment_method: 'stripe',
    payment_provider: 'stripe',
    plan_id: 0,
    plan_title: '',
    payable: false,
  }

  render(
    <I18nextProvider i18n={i18n}>
      <BillSummaryCard bill={topUpBill} />
    </I18nextProvider>
  )
  expect(screen.getByText('钱包充值')).toBeVisible()
  expect(screen.getByText('成功')).toBeVisible()
  expect(screen.getByText('到账额度')).toBeVisible()
  expect(screen.getByText('$20')).toBeVisible()
})

it('shows redemption-code credits with the credited quota and code name', () => {
  const redemptionBill: BillDetail = {
    ...subscriptionBill,
    trade_no: 'REDEEM-7',
    kind: 'redemption',
    status: 'success',
    money: 0,
    amount: 250_000,
    credit_quota: 250_000,
    payment_method: 'redemption',
    payment_provider: 'redemption',
    plan_id: 0,
    plan_title: '',
    payable: false,
    redemption_code_id: 7,
    redemption_code_name: 'Welcome bonus',
  }

  render(
    <I18nextProvider i18n={i18n}>
      <BillSummaryCard bill={redemptionBill} />
    </I18nextProvider>
  )
  expect(screen.getAllByText('兑换码').length).toBeGreaterThan(0)
  expect(screen.getByText('到账额度')).toBeVisible()
  expect(screen.getByText(/Welcome bonus #7/)).toBeVisible()
})

it('shows team purchase details', () => {
  const teamBill: BillDetail = {
    ...subscriptionBill,
    trade_no: 'TEAMSEAT1',
    kind: 'team',
    status: 'success',
    money: 48,
    amount: 0,
    credit_quota: 0,
    payment_method: 'balance',
    payment_provider: 'balance',
    plan_id: 0,
    plan_title: '',
    payable: false,
    team_id: 1,
    team_name: 'Test Team',
    team_action: 'seat',
    seats: 4,
    team_plan_name: 'Team Pro',
  }

  render(
    <I18nextProvider i18n={i18n}>
      <BillSummaryCard bill={teamBill} />
    </I18nextProvider>
  )
  expect(screen.getAllByText('团队').length).toBeGreaterThan(0)
  expect(screen.getByText('Test Team')).toBeVisible()
  expect(screen.getByText('团队席位')).toBeVisible()
  expect(screen.getByText('4')).toBeVisible()
  expect(screen.getByText('Team Pro')).toBeVisible()
})
