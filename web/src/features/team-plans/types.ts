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

export interface TeamPlanRecord {
  id: number
  title: string
  subtitle?: string
  price_per_seat: number
  quota_per_seat: number
  duration_months: number
  min_seats: number
  max_seats: number
  shared_pool_enabled: boolean
  group_ratios?: string
  model_ratios?: string
  allowed_models?: string
  release_threshold: number
  max_keys_per_member: number
  enabled: boolean
  sort_order: number
}

export interface TeamSelfMember {
  id: number
  user_id: number
  username: string
  role: string
  status: string
  capabilities: string[]
}

export interface TeamSelfData {
  team: {
    id: number
    name: string
    status: string
  } | null
  member: TeamSelfMember | null
  subscription: {
    id: number
    status: string
    seat_count: number
    end_time: number
    cycle_end: number
  } | null
  quota: Record<string, number> | null
}

export interface CreateTeamRequest {
  name: string
}

export interface PurchaseTeamSeatsRequest {
  team_id?: number
  plan_id: number
  seats: number
}
