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

export interface ApiResponse<T = unknown> {
  success: boolean
  message?: string
  data?: T
}

export interface AdminTeamPlan {
  id: number
  title: string
  subtitle: string
  display_config: string
  price_per_seat: number
  quota_per_seat: number
  duration_months: number
  min_seats: number
  max_seats: number
  shared_pool_enabled: boolean
  group_ratios: string
  model_ratios: string
  allowed_models: string
  release_threshold: number
  max_keys_per_member: number
  enabled: boolean
  sort_order: number
}

export interface AdminTeamPack {
  id: number
  name: string
  description: string
  price: number
  quota: number
  enabled: boolean
  sort_order: number
}

export interface AdminTeam {
  id: number
  name: string
  owner_id: number
  status: string
  created_at: number
}

export interface AdminTeamLedgerEntry {
  id: number
  team_id: number
  delta: number
  balance_after: number
  kind: string
  note: string
  created_at: number
}

// Plans CRUD (§9.3)
export async function getAdminTeamPlans(): Promise<ApiResponse<AdminTeamPlan[]>> {
  const res = await api.get('/api/team/admin/plans')
  return res.data
}

export async function createAdminTeamPlan(
  plan: Partial<AdminTeamPlan>
): Promise<ApiResponse<AdminTeamPlan>> {
  const res = await api.post('/api/team/admin/plans', { plan })
  return res.data
}

export async function updateAdminTeamPlan(
  id: number,
  plan: Partial<AdminTeamPlan>
): Promise<ApiResponse<AdminTeamPlan>> {
  const res = await api.put(`/api/team/admin/plans/${id}`, { plan })
  return res.data
}

export async function patchAdminTeamPlanStatus(
  id: number,
  enabled: boolean
): Promise<ApiResponse<AdminTeamPlan>> {
  const res = await api.patch(`/api/team/admin/plans/${id}`, { enabled })
  return res.data
}

// Packs CRUD (§9.3)
export async function getAdminTeamPacks(): Promise<ApiResponse<AdminTeamPack[]>> {
  const res = await api.get('/api/team/admin/packs')
  return res.data
}

export async function createAdminTeamPack(
  pack: Partial<AdminTeamPack>
): Promise<ApiResponse<AdminTeamPack>> {
  const res = await api.post('/api/team/admin/packs', { pack })
  return res.data
}

export async function updateAdminTeamPack(
  id: number,
  pack: Partial<AdminTeamPack>
): Promise<ApiResponse<AdminTeamPack>> {
  const res = await api.put(`/api/team/admin/packs/${id}`, { pack })
  return res.data
}

export async function deleteAdminTeamPack(id: number): Promise<ApiResponse> {
  const res = await api.delete(`/api/team/admin/packs/${id}`)
  return res.data
}

// Teams administration (§9.3)
export async function getAdminTeams(
  keyword: string,
  page: number,
  pageSize: number
): Promise<ApiResponse<{ items: AdminTeam[]; total: number }>> {
  const res = await api.get('/api/team/admin/teams', {
    params: { keyword, p: page, page_size: pageSize },
  })
  return res.data
}

export async function adjustTeamQuota(
  teamId: number,
  quota: number,
  reason: string
): Promise<ApiResponse> {
  const res = await api.post(`/api/team/admin/teams/${teamId}/quota`, {
    team_id: teamId,
    quota,
    reason,
  })
  return res.data
}

export async function invalidateTeamSubscription(
  teamId: number
): Promise<ApiResponse> {
  const res = await api.post(
    `/api/team/admin/teams/${teamId}/subscription/invalidate`
  )
  return res.data
}

export async function getTeamLedger(
  teamId: number,
  page: number,
  pageSize: number
): Promise<ApiResponse<{ items: AdminTeamLedgerEntry[]; total: number }>> {
  const res = await api.get(`/api/team/admin/teams/${teamId}/ledger`, {
    params: { p: page, page_size: pageSize },
  })
  return res.data
}
