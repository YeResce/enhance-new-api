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
  ApiResponse,
  CreateTeamRequest,
  PurchaseTeamSeatsRequest,
  TeamPlanRecord,
  TeamSelfData,
} from './types'

// GET /api/team/plans — public marketplace (§9.2)
export async function getTeamPlans(): Promise<ApiResponse<TeamPlanRecord[]>> {
  const res = await api.get('/api/team/plans')
  return res.data
}

// GET /api/team/self — the caller's team overview used by the purchase flow
export async function getTeamSelf(): Promise<ApiResponse<TeamSelfData | null>> {
  const res = await api.get('/api/team/self')
  return res.data
}

// POST /api/team — create a team when the caller has none
export async function createTeam(
  data: CreateTeamRequest
): Promise<ApiResponse<{ id: number; name: string; status: string }>> {
  const res = await api.post('/api/team/', data)
  return res.data
}

// POST /api/team/seats/purchase — balance purchase of seats (§9.2)
export async function purchaseTeamSeats(
  data: PurchaseTeamSeatsRequest
): Promise<ApiResponse<{ money: number }>> {
  const res = await api.post('/api/team/seats/purchase', data)
  return res.data
}
