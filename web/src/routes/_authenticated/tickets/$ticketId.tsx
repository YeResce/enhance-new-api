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

import { TicketDetailPage } from '@/features/support-tickets/ticket-detail-page'

export const Route = createFileRoute('/_authenticated/tickets/$ticketId')({
  beforeLoad: ({ params }) => {
    const ticketId = Number(params.ticketId)
    if (!Number.isSafeInteger(ticketId) || ticketId < 1) {
      throw redirect({ to: '/tickets' })
    }
  },
  component: UserTicketDetailRoute,
})

function UserTicketDetailRoute() {
  const { ticketId } = Route.useParams()
  return <TicketDetailPage ticketId={Number(ticketId)} admin={false} />
}
