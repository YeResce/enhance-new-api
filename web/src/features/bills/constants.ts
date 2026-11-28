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
import type { StatusBadgeProps } from '@/components/status-badge'

import { BILL_KIND, BILL_STATUS, type BillKind, type BillStatus } from './types'

type BillStatusConfig = {
  labelKey: string
  variant: StatusBadgeProps['variant']
}

export const BILL_KIND_LABELS: Record<BillKind, string> = {
  [BILL_KIND.WALLET_TOPUP]: 'Wallet Top-up',
  [BILL_KIND.SUBSCRIPTION]: 'Subscription',
  [BILL_KIND.REDEMPTION]: 'Redemption Code',
  [BILL_KIND.TEAM]: 'Team',
}

export const BILL_KIND_VARIANTS: Record<BillKind, StatusBadgeProps['variant']> =
  {
    [BILL_KIND.WALLET_TOPUP]: 'neutral',
    [BILL_KIND.SUBSCRIPTION]: 'info',
    [BILL_KIND.REDEMPTION]: 'purple',
    [BILL_KIND.TEAM]: 'teal',
  }

export const BILL_TEAM_ACTION_LABELS: Record<string, string> = {
  seat: 'Team seats',
  renewal: 'Team renewal',
  addon: 'Add-on pack',
}

export const BILL_STATUS_CONFIG: Record<BillStatus, BillStatusConfig> = {
  [BILL_STATUS.SUCCESS]: {
    labelKey: 'Success',
    variant: 'success',
  },
  [BILL_STATUS.PENDING]: {
    labelKey: 'Pending',
    variant: 'warning',
  },
  [BILL_STATUS.FAILED]: {
    labelKey: 'Failed',
    variant: 'danger',
  },
  [BILL_STATUS.EXPIRED]: {
    labelKey: 'Expired',
    variant: 'neutral',
  },
  [BILL_STATUS.CANCELLED]: {
    labelKey: 'Cancelled',
    variant: 'neutral',
  },
}

export const BILL_KIND_FILTER_VALUES: BillKind[] = [
  BILL_KIND.WALLET_TOPUP,
  BILL_KIND.SUBSCRIPTION,
  BILL_KIND.REDEMPTION,
  BILL_KIND.TEAM,
]

export const BILL_STATUS_FILTER_VALUES: BillStatus[] = [
  BILL_STATUS.PENDING,
  BILL_STATUS.SUCCESS,
  BILL_STATUS.FAILED,
  BILL_STATUS.EXPIRED,
  BILL_STATUS.CANCELLED,
]

/** Payment method display names, keyed by method or provider identifier. */
export const BILL_PAYMENT_METHOD_LABELS: Record<string, string> = {
  stripe: 'Stripe',
  creem: 'Creem',
  waffo: 'Waffo',
  waffo_pancake: 'Waffo Pancake',
  alipay: 'Alipay',
  wxpay: 'WeChat Pay',
  balance: 'Balance',
  redemption: 'Redemption Code',
}

export const BILL_ERROR_MESSAGES = {
  LOAD_FAILED: 'Failed to load bills',
  DETAIL_LOAD_FAILED: 'Failed to load bill details',
  CREATE_FAILED: 'Failed to create bill',
  PAY_FAILED: 'Payment request failed',
  CANCEL_FAILED: 'Failed to cancel bill',
  COMPLETE_FAILED: 'Failed to complete order',
} as const
