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
export interface ApiResponse<T = unknown> {
  success: boolean
  message?: string
  data?: T
}

export interface PageInfo<T> {
  page: number
  page_size: number
  total: number
  items?: T
}

export interface TeamSelfMember {
  id: number
  user_id: number
  username: string
  display_name: string
  role: string
  status: string
  capabilities: string[]
  model_limits: string
  base_limit?: number
  cycle_base_used?: number
  cycle_addon_used?: number
  cycle_standard_tokens?: number
  cycle_requests?: number
  seat_id: number
  seat_status: string
  joined_at: number
  activated_at: number
}

export interface TeamInfo {
  id: number
  name: string
  owner_id: number
  status: string
  created_at: number
}

export interface TeamSubscription {
  id: number
  team_id: number
  plan_id: number
  status: string
  seat_count: number
  start_time: number
  end_time: number
  cycle_start: number
  cycle_end: number
}

export interface TeamSeat {
  id: number
  team_id: number
  seat_index: number
  status: string
  member_id: number | null
  cycle_granted?: number
  cycle_used?: number
  allocated_quota?: number
  addon_balance?: number
  start_time: number
  end_time: number
  locked_reason: string
}

export interface TeamInvitation {
  id: number
  team_id: number
  mode: 'username' | 'email' | 'link'
  team_name?: string
  invitee_user_id: number
  invitee_hint: string
  seat_id: number
  role: string
  status: string
  expires_at: number
  created_at: number
}

export interface TeamUsageSummary {
  requests: number
  prompt_tokens: number
  completion_tokens: number
  total_tokens: number
  quota: number
  base_quota: number
  addon_quota: number
}

export interface TeamQuotaAccount {
  id: number
  team_id: number
  pool_cycle_granted: number
  pool_cycle_used: number
  pool_addon_balance: number
}

export interface TeamUsageMemberRow {
  member_id: number
  requests: number
  total_tokens: number
  quota: number
  base_quota: number
  addon_quota: number
  standard_tokens: number
  cycle_base_used: number
  cycle_addon_used: number
  base_limit: number
}

export interface TeamUsageRecord {
  id: number
  request_id: string
  member_id: number
  seat_id: number
  model: string
  group: string
  prompt_tokens: number
  completion_tokens: number
  total_tokens: number
  quota: number
  base_quota: number
  addon_quota: number
  status: string
  created_at: number
}

export interface TeamOrder {
  id: number
  kind: string
  team_id: number
  plan_id: number
  pack_id: number
  seats: number
  money: number
  trade_no: string
  status: string
  payer_id: number
  payment_method: string
  create_time: number
}

export interface TeamToken {
  id: number
  user_id: number
  key: string
  name: string
  status: number
  group: string
  model_limits: string
  created_time: number
  expired_time: number
  team_id: number
  team_created_by: number
}

export interface TeamPack {
  id: number
  name: string
  description: string
  price: number
  quota: number
  enabled: boolean
}

export interface TeamSelfData {
  team: TeamInfo | null
  member: TeamSelfMember | null
  seat: TeamSeat | null
  subscription: TeamSubscription | null
  quota: Record<string, number> | null
  key_groups?: string[]
  key_models?: string[]
  key_auto_groups?: string[]
  max_key_auto_groups?: number
}
