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
import { createFileRoute, redirect } from '@tanstack/react-router'
import z from 'zod'

import { AdminSupportTickets } from '@/features/support-tickets/admin-list'
import {
  SUPPORT_TICKET_CATEGORIES,
  SUPPORT_TICKET_PRIORITIES,
  SUPPORT_TICKET_STATUSES,
} from '@/features/support-tickets/types'
import { hasPermission } from '@/lib/admin-permissions'
import { ROLE } from '@/lib/roles'
import { useAuthStore } from '@/stores/auth-store'

const ticketSearchSchema = z.object({
  page: z.number().optional().catch(1),
  pageSize: z.number().optional().catch(10),
  filter: z.string().optional().catch(''),
  status: z.array(z.enum(SUPPORT_TICKET_STATUSES)).optional().catch([]),
  category: z.array(z.enum(SUPPORT_TICKET_CATEGORIES)).optional().catch([]),
  priority: z.array(z.enum(SUPPORT_TICKET_PRIORITIES)).optional().catch([]),
  assignee: z.array(z.string()).optional().catch([]),
})

export const Route = createFileRoute('/_authenticated/admin/tickets/')({
  beforeLoad: () => {
    const user = useAuthStore.getState().auth.user
    if (
      !user ||
      user.role < ROLE.ADMIN ||
      !hasPermission(user, 'support_ticket', 'read')
    ) {
      throw redirect({ to: '/403' })
    }
  },
  validateSearch: ticketSearchSchema,
  component: AdminSupportTickets,
})
