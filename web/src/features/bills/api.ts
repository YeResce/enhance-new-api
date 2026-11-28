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
import { api } from '@/lib/api'

import type {
  BillApiResponse,
  BillDetail,
  BillListPage,
  BillListParams,
  BillPaymentInstruction,
  BillPayRequest,
  CreateSubscriptionBillResult,
} from './types'

function billListQuery(params: BillListParams): string {
  const query = new URLSearchParams({
    p: String(params.page),
    page_size: String(params.pageSize),
  })
  if (params.keyword) query.set('keyword', params.keyword)
  if (params.kind) query.set('type', params.kind)
  if (params.status) query.set('status', params.status)
  return query.toString()
}

export async function listBills(
  params: BillListParams
): Promise<BillApiResponse<BillListPage>> {
  const path = params.all ? '/api/bill/admin' : '/api/bill'
  const res = await api.get(`${path}?${billListQuery(params)}`)
  return res.data
}

export async function getBill(
  tradeNo: string,
  options: { all?: boolean } = {}
): Promise<BillApiResponse<BillDetail>> {
  const base = options.all ? '/api/bill/admin' : '/api/bill'
  const res = await api.get(`${base}/${encodeURIComponent(tradeNo)}`)
  return res.data
}

export async function createSubscriptionBill(
  planId: number
): Promise<BillApiResponse<CreateSubscriptionBillResult>> {
  const res = await api.post('/api/bill', { plan_id: planId })
  return res.data
}

export async function payBill(
  tradeNo: string,
  request: BillPayRequest
): Promise<BillApiResponse<BillPaymentInstruction>> {
  const res = await api.post(
    `/api/bill/${encodeURIComponent(tradeNo)}/pay`,
    request,
    { skipBusinessError: true } as Record<string, unknown>
  )
  return res.data
}

export async function cancelBill(tradeNo: string): Promise<BillApiResponse> {
  const res = await api.post(`/api/bill/${encodeURIComponent(tradeNo)}/cancel`)
  return res.data
}

export async function completeTopUpOrder(
  tradeNo: string
): Promise<BillApiResponse> {
  const res = await api.post('/api/user/topup/complete', {
    trade_no: tradeNo,
  })
  return res.data
}
