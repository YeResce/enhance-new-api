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
  SupportTicketApiResponse,
  SupportTicketAssignee,
  SupportTicketDetail,
  SupportTicketPage,
  SupportTicketReplyTemplate,
  SupportTicketStatus,
  SupportTicket,
} from './types'

export interface SupportTicketListParams {
  p: number
  page_size: number
  keyword?: string
  status?: string
  category?: string
  priority?: string
  assignee_id?: string
}

export interface CreateSupportTicketRequest {
  subject: string
  category: string
  priority: string
  body: string
}

export async function getUserSupportTickets(
  params: SupportTicketListParams
): Promise<SupportTicketApiResponse<SupportTicketPage>> {
  const response = await api.get('/api/tickets', { params })
  return response.data
}

export async function createSupportTicket(
  request: CreateSupportTicketRequest
): Promise<SupportTicketApiResponse<SupportTicket>> {
  const response = await api.post('/api/tickets', request)
  return response.data
}

export async function getUserSupportTicket(
  id: number
): Promise<SupportTicketApiResponse<SupportTicketDetail>> {
  const response = await api.get(`/api/tickets/${id}`)
  return response.data
}

export async function replyToUserSupportTicket(
  id: number,
  body: string
): Promise<SupportTicketApiResponse<{ ticket_id: number }>> {
  const response = await api.post(`/api/tickets/${id}/replies`, { body })
  return response.data
}

export async function updateUserSupportTicketStatus(
  id: number,
  status: SupportTicketStatus
): Promise<SupportTicketApiResponse<{ ticket_id: number; status: string }>> {
  const response = await api.patch(`/api/tickets/${id}/status`, { status })
  return response.data
}

export async function getAdminSupportTickets(
  params: SupportTicketListParams
): Promise<SupportTicketApiResponse<SupportTicketPage>> {
  const response = await api.get('/api/admin/tickets', { params })
  return response.data
}

export async function getAdminSupportTicket(
  id: number
): Promise<SupportTicketApiResponse<SupportTicketDetail>> {
  const response = await api.get(`/api/admin/tickets/${id}`)
  return response.data
}

export async function replyToAdminSupportTicket(
  id: number,
  body: string
): Promise<SupportTicketApiResponse<{ ticket_id: number }>> {
  const response = await api.post(`/api/admin/tickets/${id}/replies`, {
    body,
  })
  return response.data
}

export async function addAdminSupportTicketNote(
  id: number,
  body: string
): Promise<SupportTicketApiResponse<{ ticket_id: number }>> {
  const response = await api.post(`/api/admin/tickets/${id}/internal-notes`, {
    body,
  })
  return response.data
}

export async function updateAdminSupportTicket(
  id: number,
  update: {
    status?: SupportTicketStatus
    priority?: string
    assignee_id?: number
  }
): Promise<SupportTicketApiResponse<{ ticket_id: number }>> {
  const response = await api.patch(`/api/admin/tickets/${id}`, update)
  return response.data
}

export async function getSupportTicketAssignees(): Promise<
  SupportTicketApiResponse<SupportTicketAssignee[]>
> {
  const response = await api.get('/api/admin/tickets/assignees')
  return response.data
}

export async function getSupportTicketReplyTemplates(): Promise<
  SupportTicketApiResponse<SupportTicketReplyTemplate[]>
> {
  const response = await api.get('/api/admin/tickets/reply-templates')
  return response.data
}

export async function createSupportTicketReplyTemplate(request: {
  title: string
  body: string
}): Promise<SupportTicketApiResponse<SupportTicketReplyTemplate>> {
  const response = await api.post('/api/admin/tickets/reply-templates', request)
  return response.data
}

export async function updateSupportTicketReplyTemplate(
  id: number,
  request: { title: string; body: string }
): Promise<SupportTicketApiResponse<SupportTicketReplyTemplate>> {
  const response = await api.put(
    `/api/admin/tickets/reply-templates/${id}`,
    request
  )
  return response.data
}

export async function deleteSupportTicketReplyTemplate(
  id: number
): Promise<SupportTicketApiResponse<{ id: number }>> {
  const response = await api.delete(`/api/admin/tickets/reply-templates/${id}`)
  return response.data
}
