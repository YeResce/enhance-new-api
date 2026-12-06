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
export const SUPPORT_TICKET_CATEGORIES = [
  'account',
  'billing',
  'api_usage',
  'bug_report',
  'other',
] as const

export const SUPPORT_TICKET_PRIORITIES = [
  'low',
  'normal',
  'high',
  'urgent',
] as const

export const SUPPORT_TICKET_STATUSES = [
  'open',
  'waiting_user',
  'resolved',
  'closed',
] as const

export type SupportTicketCategory = (typeof SUPPORT_TICKET_CATEGORIES)[number]
export type SupportTicketPriority = (typeof SUPPORT_TICKET_PRIORITIES)[number]
export type SupportTicketStatus = (typeof SUPPORT_TICKET_STATUSES)[number]

export interface SupportTicket {
  id: number
  user_id: number
  subject: string
  category: SupportTicketCategory
  priority: SupportTicketPriority
  status: SupportTicketStatus
  assignee_id?: number
  created_at: number
  updated_at: number
}

export interface SupportTicketMessage {
  id: number
  ticket_id: number
  author_id: number
  author_role: number
  visibility: 'public' | 'internal'
  body: string
  created_at: number
}

export interface SupportTicketListItem extends SupportTicket {
  username?: string
  assignee_name?: string
  last_message?: string
  unread: boolean
}

export interface SupportTicketDetail {
  ticket: SupportTicket
  messages: SupportTicketMessage[]
  username?: string
  assignee_name?: string
  appeal?: {
    id: number
    reason: string
    decision?: 'approved' | 'rejected'
    decision_note?: string
    active: boolean
  }
}

export interface SupportTicketPage {
  items: SupportTicketListItem[]
  total: number
}

export interface SupportTicketReplyTemplate {
  id: number
  title: string
  body: string
  created_by: number
  created_at: number
  updated_at: number
}

export interface SupportTicketAssignee {
  id: number
  username: string
}

export interface SupportTicketApiResponse<T = unknown> {
  success?: boolean
  message?: string
  data?: T
}
