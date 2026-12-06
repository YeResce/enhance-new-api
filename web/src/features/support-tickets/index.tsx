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
import {
  createServerError,
  getServerErrorMessage,
  requireServerSuccess,
} from '@/lib/server-error-message'

import { getUserSupportTickets } from './api'
import { CreateTicketDialog } from './components/create-ticket-dialog'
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

const route = getRouteApi('/_authenticated/tickets/')

export function SupportTickets() {
  const { t, i18n } = useTranslation()
  const isMobile = useMediaQuery('(max-width: 640px)')
  const [createOpen, setCreateOpen] = useState(false)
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

  const { data, isLoading, isFetching, isError, error, refetch } = useQuery({
    queryKey: [
      'support-tickets',
      pagination.pageIndex + 1,
      pagination.pageSize,
      globalFilter,
      statusFilter,
      categoryFilter,
      priorityFilter,
    ],
    queryFn: async () => {
      const response = requireServerSuccess(
        await getUserSupportTickets({
          p: pagination.pageIndex + 1,
          page_size: pagination.pageSize,
          keyword: globalFilter?.trim() || undefined,
          status: statusFilter[0],
          category: categoryFilter[0],
          priority: priorityFilter[0],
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
            to='/tickets/$ticketId'
            params={{ ticketId: String(row.original.id) }}
            className='text-foreground hover:text-primary font-medium'
          >
            {row.original.subject}
          </Link>
        ),
        size: 260,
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
        accessorKey: 'last_message',
        header: t('Latest message'),
        meta: { mobileDescription: true },
        cell: ({ row }) => (
          <span className='text-muted-foreground block max-w-[24rem] truncate'>
            {row.original.last_message || t('No messages yet')}
          </span>
        ),
        size: 300,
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

  return (
    <>
      <SectionPageLayout fixedContent>
        <SectionPageLayout.Title>
          {t('Support tickets')}
        </SectionPageLayout.Title>
        <SectionPageLayout.Actions>
          <Button onClick={() => setCreateOpen(true)}>
            {t('Create ticket')}
          </Button>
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
                : t('No support tickets yet')
            }
            emptyDescription={
              isError
                ? getServerErrorMessage(
                    error,
                    t('Try again to load your support tickets.')
                  )
                : t('Create a ticket to start a conversation with support.')
            }
            emptyAction={
              isError ? (
                <Button variant='outline' onClick={() => void refetch()}>
                  {t('Retry')}
                </Button>
              ) : (
                <Button onClick={() => setCreateOpen(true)}>
                  {t('Create ticket')}
                </Button>
              )
            }
            skeletonKeyPrefix='support-tickets-skeleton'
            toolbarProps={{
              searchPlaceholder: t('Filter by subject or message...'),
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
              ],
            }}
          />
        </SectionPageLayout.Content>
      </SectionPageLayout>
      <CreateTicketDialog open={createOpen} onOpenChange={setCreateOpen} />
    </>
  )
}
