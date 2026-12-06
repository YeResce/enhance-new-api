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
import type { ArcoTagTone } from '@/components/arco'

import type {
  SupportTicketCategory,
  SupportTicketPriority,
  SupportTicketStatus,
} from './types'

export const SUPPORT_TICKET_CATEGORY_LABELS: Record<
  SupportTicketCategory,
  string
> = {
  account: 'Account access',
  billing: 'Billing',
  api_usage: 'API usage',
  bug_report: 'Bug report',
  other: 'Other',
}

export const SUPPORT_TICKET_PRIORITY_LABELS: Record<
  SupportTicketPriority,
  string
> = {
  low: 'Low',
  normal: 'Normal',
  high: 'High',
  urgent: 'Urgent',
}

export const SUPPORT_TICKET_STATUS_LABELS: Record<SupportTicketStatus, string> =
  {
    open: 'Open',
    waiting_user: 'Waiting for user',
    resolved: 'Resolved',
    closed: 'Closed',
  }

export function getSupportTicketStatusTone(
  status: SupportTicketStatus
): ArcoTagTone {
  switch (status) {
    case 'open':
      return 'primary'
    case 'waiting_user':
      return 'warning'
    case 'resolved':
      return 'success'
    case 'closed':
      return 'neutral'
  }
}

export function getSupportTicketPriorityTone(
  priority: SupportTicketPriority
): ArcoTagTone {
  switch (priority) {
    case 'low':
    case 'normal':
      return 'neutral'
    case 'high':
      return 'warning'
    case 'urgent':
      return 'danger'
  }
}
