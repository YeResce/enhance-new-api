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
  PageInfo,
  TeamInvitation,
  TeamSelfMember,
  TeamOrder,
  TeamPack,
  TeamQuotaAccount,
  TeamSeat,
  TeamSelfData,
  TeamSubscription,
  TeamToken,
  TeamUsageMemberRow,
  TeamUsageRecord,
  TeamUsageSummary,
} from './types'

// Team self overview (§9.2)
export async function getTeamSelf(): Promise<ApiResponse<TeamSelfData | null>> {
  const res = await api.get('/api/team/self', { skipErrorHandler: true })
  return res.data
}

export async function listTeamMembers(): Promise<
  ApiResponse<TeamSelfMember[]>
> {
  const res = await api.get('/api/team/members')
  return res.data
}

export async function updateTeamMember(
  id: number,
  data: {
    role?: string
    capabilities?: string[]
    model_limits?: string[]
    base_limit?: number
  }
): Promise<ApiResponse<TeamSelfMember>> {
  const res = await api.patch(`/api/team/members/${id}`, data)
  return res.data
}

export async function removeTeamMember(id: number): Promise<ApiResponse> {
  const res = await api.delete(`/api/team/members/${id}`)
  return res.data
}

export async function activateTeamMember(
  id: number,
  seatId?: number
): Promise<ApiResponse> {
  const res = await api.post(`/api/team/members/${id}/activate`, {
    seat_id: seatId,
  })
  return res.data
}

export async function leaveTeam(): Promise<ApiResponse> {
  const res = await api.post('/api/team/leave')
  return res.data
}

export async function renameTeam(name: string): Promise<ApiResponse> {
  const res = await api.patch('/api/team/', { name })
  return res.data
}

export async function dissolveTeam(): Promise<ApiResponse> {
  const res = await api.delete('/api/team/')
  return res.data
}

// Invitations & join requests (§9.2)
export async function listTeamInvitations(
  page: number,
  pageSize: number
): Promise<ApiResponse<PageInfo<TeamInvitation[]>>> {
  const res = await api.get('/api/team/invitations', {
    params: { p: page, page_size: pageSize },
  })
  return res.data
}

export async function createTeamInvitation(data: {
  mode: TeamInvitation['mode']
  invitee?: string
  role?: string
}): Promise<ApiResponse<{ invitation: TeamInvitation; token?: string }>> {
  const res = await api.post('/api/team/invitations', data)
  return res.data
}

export async function revokeTeamInvitation(id: number): Promise<ApiResponse> {
  const res = await api.delete(`/api/team/invitations/${id}`)
  return res.data
}

export async function listSelfTeamInvitations(): Promise<
  ApiResponse<TeamInvitation[]>
> {
  const res = await api.get('/api/team/invitations/self')
  return res.data
}

export async function respondToTeamInvitation(
  id: number,
  action: 'accept' | 'decline'
): Promise<ApiResponse> {
  const res = await api.post(`/api/team/invitations/${id}/${action}`)
  return res.data
}

export async function applyTeamJoinLink(token: string): Promise<ApiResponse> {
  const res = await api.post('/api/team/invitations/apply', { token })
  return res.data
}

export async function resendTeamInvitation(
  id: number
): Promise<ApiResponse<{ token?: string }>> {
  const res = await api.post(`/api/team/invitations/${id}/resend`)
  return res.data
}

export async function listTeamJoinRequests(
  page: number,
  pageSize: number
): Promise<ApiResponse<PageInfo<TeamInvitation[]>>> {
  const res = await api.get('/api/team/join-requests', {
    params: { p: page, page_size: pageSize },
  })
  return res.data
}

export async function approveTeamJoinRequest(
  id: number,
  seatId?: number
): Promise<ApiResponse> {
  const res = await api.post(`/api/team/join-requests/${id}/approve`, {
    seat_id: seatId,
  })
  return res.data
}

export async function rejectTeamJoinRequest(id: number): Promise<ApiResponse> {
  const res = await api.post(`/api/team/join-requests/${id}/reject`)
  return res.data
}

// Seats (§9.2)
export async function listTeamSeats(): Promise<ApiResponse<TeamSeat[]>> {
  const res = await api.get('/api/team/seats')
  return res.data
}

export async function adjustSeatAllocation(
  id: number,
  quota: number
): Promise<ApiResponse> {
  const res = await api.post(`/api/team/seats/${id}/allocation`, { quota })
  return res.data
}

export async function assignSeat(
  seatId: number,
  memberId: number
): Promise<ApiResponse> {
  const res = await api.post(`/api/team/seats/${seatId}/assign`, {
    member_id: memberId,
  })
  return res.data
}

// Subscription, purchase, packs (§9.2)
export async function getTeamSubscription(): Promise<
  ApiResponse<{
    subscription: TeamSubscription | null
    plan: Record<string, unknown> | null
    orders: TeamOrder[]
  }>
> {
  const res = await api.get('/api/team/subscription')
  return res.data
}

export type CreateTeamOrderKind = 'seat' | 'renewal' | 'addon'

export interface CreateTeamOrderRequest {
  kind: CreateTeamOrderKind
  team_id?: number
  plan_id?: number
  seats?: number
  pack_id?: number
  seat_id?: number
}

/**
 * Create a pending team purchase bill. Payment (wallet balance) happens on the
 * bill detail page; no seats or quota are granted here.
 */
export async function createTeamOrder(
  data: CreateTeamOrderRequest
): Promise<ApiResponse<{ trade_no: string; money: number }>> {
  const res = await api.post('/api/team/orders', data)
  return res.data
}

export async function listTeamPacks(): Promise<
  ApiResponse<{ packs: TeamPack[]; shared_pool: boolean }>
> {
  const res = await api.get('/api/team/packs')
  return res.data
}

// Usage (§9.2, §4.10)
export async function getTeamUsageSummary(): Promise<
  ApiResponse<{
    summary: TeamUsageSummary
    pool?: TeamQuotaAccount
    seats?: Record<string, number>
    cycle_start?: number
    cycle_end?: number
  }>
> {
  const res = await api.get('/api/team/usage/summary', {
    skipErrorHandler: true,
  })
  return res.data
}

export async function getTeamUsageMembers(): Promise<
  ApiResponse<TeamUsageMemberRow[]>
> {
  const res = await api.get('/api/team/usage/members')
  return res.data
}

export async function getTeamUsageRecords(
  page: number,
  pageSize: number,
  memberId?: number
): Promise<ApiResponse<PageInfo<TeamUsageRecord[]>>> {
  const res = await api.get('/api/team/usage/records', {
    params: { p: page, page_size: pageSize, member_id: memberId },
  })
  return res.data
}

// Team keys (§9.2, §4.9)
export async function listTeamTokens(): Promise<
  ApiResponse<{ items: TeamToken[]; managed: boolean }>
> {
  const res = await api.get('/api/team/tokens')
  return res.data
}

export async function createTeamToken(data: {
  name: string
  owner_user_id: number
  group: string
  model_limits?: string[]
  expired_time?: number
  remain_quota?: number
  unlimited_quota?: boolean
  allow_ips?: string
  allow_team_quota_query?: boolean
  auto_groups?: string[]
  cross_group_retry?: boolean
}): Promise<ApiResponse<{ token: TeamToken; key?: string }>> {
  const res = await api.post('/api/team/tokens', data)
  return res.data
}

export async function revealTeamToken(
  id: number
): Promise<ApiResponse<{ key: string }>> {
  const res = await api.get(`/api/team/tokens/${id}/key`, {
    adapter: 'fetch',
    fetchOptions: { cache: 'no-store' },
  })
  return res.data
}

export async function revokeTeamToken(id: number): Promise<ApiResponse> {
  const res = await api.delete(`/api/team/tokens/${id}`)
  return res.data
}
