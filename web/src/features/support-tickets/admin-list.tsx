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
import { useQuery } from '@tanstack/react-query'
import { getRouteApi, Link } from '@tanstack/react-router'
import type { ColumnDef } from '@tanstack/react-table'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { ArcoTag } from '@/components/arco'
import { DataTablePage, useDataTable } from '@/components/data-table'
import { SectionPageLayout } from '@/components/layout'
import { TableId } from '@/components/table-id'
import { Button } from '@/components/ui/button'
import { useMediaQuery } from '@/hooks'
import { useTableUrlState } from '@/hooks/use-table-url-state'
import { hasPermission } from '@/lib/admin-permissions'
import {
  createServerError,
  getServerErrorMessage,
  requireServerSuccess,
} from '@/lib/server-error-message'
import { useAuthStore } from '@/stores/auth-store'

import { getAdminSupportTickets, getSupportTicketAssignees } from './api'
import { ReplyTemplatesDialog } from './components/reply-templates-dialog'
import {
  SUPPORT_TICKET_CATEGORY_LABELS,
  SUPPORT_TICKET_PRIORITY_LABELS,
  SUPPORT_TICKET_STATUS_LABELS,
  getSupportTicketPriorityTone,
  getSupportTicketStatusTone,
} from './constants'
import { formatSupportTicketTime } from './lib/format'
import {
  SUPPORT_TICKET_CATEGORIES,
  SUPPORT_TICKET_PRIORITIES,
  SUPPORT_TICKET_STATUSES,
  type SupportTicketListItem,
} from './types'

const route = getRouteApi('/_authenticated/admin/tickets/')

export function AdminSupportTickets() {
  const { t, i18n } = useTranslation()
  const user = useAuthStore((state) => state.auth.user)
  const canManageTemplates = hasPermission(user, 'support_ticket', 'write')
  const isMobile = useMediaQuery('(max-width: 640px)')
  const [templatesOpen, setTemplatesOpen] = useState(false)
  const {
    globalFilter,
    onGlobalFilterChange,
    columnFilters,
    onColumnFiltersChange,
    pagination,
    onPaginationChange,
    ensurePageInRange,
  } = useTableUrlState({
    search: route.useSearch(),
    navigate: route.useNavigate(),
    pagination: { defaultPage: 1, defaultPageSize: isMobile ? 10 : 20 },
    globalFilter: { enabled: true, key: 'filter' },
    columnFilters: [
      { columnId: 'status', searchKey: 'status', type: 'array' },
      { columnId: 'category', searchKey: 'category', type: 'array' },
      { columnId: 'priority', searchKey: 'priority', type: 'array' },
      { columnId: 'assignee', searchKey: 'assignee', type: 'array' },
    ],
  })
  const statusFilter =
    (columnFilters.find((filter) => filter.id === 'status')?.value as
      | string[]
      | undefined) ?? []
  const categoryFilter =
    (columnFilters.find((filter) => filter.id === 'category')?.value as
      | string[]
      | undefined) ?? []
  const priorityFilter =
    (columnFilters.find((filter) => filter.id === 'priority')?.value as
      | string[]
      | undefined) ?? []
  const assigneeFilter =
    (columnFilters.find((filter) => filter.id === 'assignee')?.value as
      | string[]
      | undefined) ?? []
  const assigneeID = assigneeFilter[0]

  const assigneesQuery = useQuery({
    queryKey: ['support-ticket-assignees'],
    queryFn: async () => {
      const response = requireServerSuccess(await getSupportTicketAssignees())
      if (!response.data) {
        throw createServerError(response, t('Failed to load ticket assignees'))
      }
      return response.data
    },
    staleTime: 5 * 60 * 1000,
  })

  const { data, isLoading, isFetching, isError, error, refetch } = useQuery({
    queryKey: [
      'admin-support-tickets',
      pagination.pageIndex + 1,
      pagination.pageSize,
      globalFilter,
      statusFilter,
      categoryFilter,
      priorityFilter,
      assigneeID,
    ],
    queryFn: async () => {
      const response = requireServerSuccess(
        await getAdminSupportTickets({
          p: pagination.pageIndex + 1,
          page_size: pagination.pageSize,
          keyword: globalFilter?.trim() || undefined,
          status: statusFilter[0],
          category: categoryFilter[0],
          priority: priorityFilter[0],
          assignee_id: assigneeID || undefined,
        })
      )
      if (!response.data) {
        throw createServerError(response, t('Failed to load tickets'))
      }
      return response.data
    },
    placeholderData: (previousData) => previousData,
  })

  const columns = useMemo<ColumnDef<SupportTicketListItem>[]>(
    () => [
      {
        accessorKey: 'id',
        header: t('ID'),
        meta: { mobileHidden: true },
        cell: ({ row }) => <TableId value={row.original.id} />,
        size: 72,
      },
      {
        accessorKey: 'subject',
        header: t('Subject'),
        meta: { mobileTitle: true },
        cell: ({ row }) => (
          <Link
            to='/admin/tickets/$ticketId'
            params={{ ticketId: String(row.original.id) }}
            className='text-foreground hover:text-primary font-medium'
          >
            {row.original.subject}
          </Link>
        ),
        size: 240,
      },
      {
        accessorKey: 'username',
        header: t('Customer'),
        meta: { mobileDescription: true },
        cell: ({ row }) => row.original.username || t('Unknown user'),
        size: 150,
      },
      {
        accessorKey: 'status',
        header: t('Status'),
        meta: { mobileBadge: true },
        cell: ({ row }) => (
          <ArcoTag tone={getSupportTicketStatusTone(row.original.status)}>
            {t(SUPPORT_TICKET_STATUS_LABELS[row.original.status])}
          </ArcoTag>
        ),
        size: 150,
      },
      {
        accessorKey: 'category',
        header: t('Category'),
        meta: { mobileHidden: true },
        cell: ({ row }) =>
          t(SUPPORT_TICKET_CATEGORY_LABELS[row.original.category]),
        size: 150,
      },
      {
        accessorKey: 'priority',
        header: t('Priority'),
        meta: { mobileHidden: true },
        cell: ({ row }) => (
          <ArcoTag tone={getSupportTicketPriorityTone(row.original.priority)}>
            {t(SUPPORT_TICKET_PRIORITY_LABELS[row.original.priority])}
          </ArcoTag>
        ),
        size: 110,
      },
      {
        id: 'assignee',
        accessorKey: 'assignee_name',
        header: t('Assignee'),
        meta: { mobileHidden: true },
        cell: ({ row }) => row.original.assignee_name || t('Unassigned'),
        size: 140,
      },
      {
        accessorKey: 'last_message',
        header: t('Latest message'),
        meta: { mobileHidden: true },
        cell: ({ row }) => (
          <span className='text-muted-foreground block max-w-[22rem] truncate'>
            {row.original.last_message || t('No messages yet')}
          </span>
        ),
        size: 280,
      },
      {
        accessorKey: 'unread',
        header: t('Unread'),
        meta: { mobileHidden: true },
        cell: ({ row }) =>
          row.original.unread ? (
            <ArcoTag tone='primary' dot>
              {t('Unread')}
            </ArcoTag>
          ) : null,
        size: 90,
      },
      {
        accessorKey: 'updated_at',
        header: t('Updated'),
        meta: { mobileHidden: true },
        cell: ({ row }) => (
          <span className='text-muted-foreground text-xs'>
            {formatSupportTicketTime(
              row.original.updated_at,
              i18n.resolvedLanguage
            )}
          </span>
        ),
        size: 170,
      },
    ],
    [i18n.resolvedLanguage, t]
  )

  const { table } = useDataTable({
    data: data?.items ?? [],
    columns,
    getRowId: (row) => String(row.id),
    columnFilters,
    globalFilter,
    pagination,
    onPaginationChange,
    onGlobalFilterChange,
    onColumnFiltersChange,
    manualPagination: true,
    manualFiltering: true,
    totalCount: data?.total ?? 0,
    ensurePageInRange,
  })

  const statusOptions = SUPPORT_TICKET_STATUSES.map((value) => ({
    value,
    label: t(SUPPORT_TICKET_STATUS_LABELS[value]),
  }))
  const categoryOptions = SUPPORT_TICKET_CATEGORIES.map((value) => ({
    value,
    label: t(SUPPORT_TICKET_CATEGORY_LABELS[value]),
  }))
  const priorityOptions = SUPPORT_TICKET_PRIORITIES.map((value) => ({
    value,
    label: t(SUPPORT_TICKET_PRIORITY_LABELS[value]),
  }))
  const assigneeOptions = [
    { value: 'unassigned', label: t('Unassigned') },
    ...(assigneesQuery.data ?? []).map((assignee) => ({
      value: String(assignee.id),
      label: assignee.username,
    })),
  ]

  return (
    <>
      <SectionPageLayout fixedContent>
        <SectionPageLayout.Title>
          {t('Support tickets')}
        </SectionPageLayout.Title>
        <SectionPageLayout.Actions>
          {canManageTemplates && (
            <Button variant='outline' onClick={() => setTemplatesOpen(true)}>
              {t('Quick replies')}
            </Button>
          )}
        </SectionPageLayout.Actions>
        <SectionPageLayout.Content>
          <DataTablePage
            table={table}
            columns={columns}
            isLoading={isLoading}
            isFetching={isFetching}
            emptyTitle={
              isError
                ? t('Unable to load tickets')
                : t('No support tickets found')
            }
            emptyDescription={
              isError
                ? getServerErrorMessage(
                    error,
                    t('Try again to load support tickets.')
                  )
                : t('Tickets from customers will appear here.')
            }
            emptyAction={
              isError ? (
                <Button variant='outline' onClick={() => void refetch()}>
                  {t('Retry')}
                </Button>
              ) : undefined
            }
            skeletonKeyPrefix='admin-support-tickets-skeleton'
            toolbarProps={{
              searchPlaceholder: t(
                'Filter by subject, message, or customer...'
              ),
              searchDebounceMs: 400,
              filters: [
                {
                  columnId: 'status',
                  title: t('Status'),
                  options: statusOptions,
                  singleSelect: true,
                },
                {
                  columnId: 'category',
                  title: t('Category'),
                  options: categoryOptions,
                  singleSelect: true,
                },
                {
                  columnId: 'priority',
                  title: t('Priority'),
                  options: priorityOptions,
                  singleSelect: true,
                },
                {
                  columnId: 'assignee',
                  title: t('Assignee'),
                  options: assigneeOptions,
                  singleSelect: true,
                },
              ],
            }}
          />
        </SectionPageLayout.Content>
      </SectionPageLayout>
      {canManageTemplates && (
        <ReplyTemplatesDialog
          open={templatesOpen}
          onOpenChange={setTemplatesOpen}
        />
      )}
    </>
  )
}
