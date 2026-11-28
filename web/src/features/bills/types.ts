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
import type { SubscriptionPlan } from '@/features/subscriptions/types'

export const BILL_KIND = {
  WALLET_TOPUP: 'wallet_topup',
  SUBSCRIPTION: 'subscription',
  REDEMPTION: 'redemption',
  TEAM: 'team',
} as const

export type BillKind = (typeof BILL_KIND)[keyof typeof BILL_KIND]

export const BILL_STATUS = {
  PENDING: 'pending',
  SUCCESS: 'success',
  FAILED: 'failed',
  EXPIRED: 'expired',
  CANCELLED: 'cancelled',
} as const

export type BillStatus = (typeof BILL_STATUS)[keyof typeof BILL_STATUS]

export interface BillItem {
  trade_no: string
  kind: BillKind
  status: BillStatus
  money: number
  amount: number
  credit_quota: number
  payment_method: string
  payment_provider: string
  create_time: number
  complete_time: number
  user_id: number
  plan_id: number
  plan_title: string
  redemption_code_id?: number
  redemption_code_name?: string
  team_id?: number
  team_name?: string
  team_action?: string
  seats?: number
  team_plan_name?: string
  team_pack_name?: string
}

export interface BillDetail extends BillItem {
  plan?: SubscriptionPlan
  payable: boolean
  allow_balance_pay: boolean
  purchase_limit_reached: boolean
  balance_cost: number
  expires_at: number
}

export interface BillApiResponse<T = unknown> {
  success?: boolean
  message?: string
  data?: T
  message_key?: string
  message_params?: Record<string, unknown>
}

export interface BillListPage {
  page: number
  page_size: number
  total: number
  items: BillItem[]
}

export interface BillListParams {
  page: number
  pageSize: number
  keyword?: string
  kind?: string
  status?: string
  all?: boolean
}

export const BILL_PAY_METHOD = {
  BALANCE: 'balance',
  EPAY: 'epay',
  STRIPE: 'stripe',
  CREEM: 'creem',
  WAFFO_PANCAKE: 'waffo_pancake',
  TOPUP: 'topup',
} as const

export type BillPayMethod =
  (typeof BILL_PAY_METHOD)[keyof typeof BILL_PAY_METHOD]

export interface BillPayRequest {
  method: BillPayMethod
  payment_method?: string
}

export type BillInstructionKind = 'completed' | 'redirect' | 'form'

export interface BillPaymentInstruction {
  kind: BillInstructionKind
  url?: string
  action?: string
  fields?: Record<string, string>
  new_tab?: boolean
}

export interface CreateSubscriptionBillResult {
  trade_no: string
}
