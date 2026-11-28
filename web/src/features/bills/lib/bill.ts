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

import {
  BILL_KIND_LABELS,
  BILL_KIND_VARIANTS,
  BILL_PAYMENT_METHOD_LABELS,
  BILL_STATUS_CONFIG,
  BILL_TEAM_ACTION_LABELS,
} from '../constants'
import {
  BILL_KIND,
  BILL_STATUS,
  type BillItem,
  type BillKind,
  type BillStatus,
} from '../types'

export function getBillStatusConfig(status: BillStatus) {
  return BILL_STATUS_CONFIG[status] ?? BILL_STATUS_CONFIG[BILL_STATUS.PENDING]
}

export function getBillKindLabel(
  kind: BillKind,
  t: (key: string) => string
): string {
  return t(BILL_KIND_LABELS[kind] ?? kind)
}

export function getBillKindVariant(
  kind: BillKind
): StatusBadgeProps['variant'] {
  return BILL_KIND_VARIANTS[kind] ?? 'neutral'
}

export function getBillPaymentMethodLabel(
  method: string,
  provider: string,
  t: (key: string) => string
): string {
  const label =
    BILL_PAYMENT_METHOD_LABELS[method] ?? BILL_PAYMENT_METHOD_LABELS[provider]
  if (!label) return method || provider || '-'
  return t(label)
}

export function getBillTeamActionLabel(
  action: string | undefined,
  t: (key: string) => string
): string {
  if (!action) return '-'
  return t(BILL_TEAM_ACTION_LABELS[action] ?? action)
}

/** Short description for the list "Details" column. */
export function getBillDetailsLabel(
  bill: BillItem,
  t: (key: string) => string
): string {
  if (bill.kind === BILL_KIND.TEAM) {
    return getBillTeamActionLabel(bill.team_action, t)
  }
  return bill.plan_title || bill.redemption_code_name || ''
}
