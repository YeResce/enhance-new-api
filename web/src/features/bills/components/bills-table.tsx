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
import { getRouteApi } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'

import { DataTablePage, useDataTable } from '@/components/data-table'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useIsAdmin } from '@/hooks/use-admin'
import { useTableUrlState } from '@/hooks/use-table-url-state'
import { createServerError } from '@/lib/server-error-message'

import { listBills } from '../api'
import {
  BILL_ERROR_MESSAGES,
  BILL_KIND_FILTER_VALUES,
  BILL_STATUS_FILTER_VALUES,
} from '../constants'
import { getBillKindLabel, getBillStatusConfig } from '../lib/bill'
import { useBillsColumns } from './bills-columns'

const route = getRouteApi('/_authenticated/bills/')

export function BillsTable() {
  const { t } = useTranslation()
  const isAdmin = useIsAdmin()
  const search = route.useSearch()
  const navigate = route.useNavigate()
  const allUsers = isAdmin && search.scope === 'all'

  const {
    globalFilter,
    onGlobalFilterChange,
    columnFilters,
    onColumnFiltersChange,
    pagination,
    onPaginationChange,
    ensurePageInRange,
  } = useTableUrlState({
    search,
    navigate,
    pagination: { defaultPage: 1, defaultPageSize: 20 },
    globalFilter: { enabled: true, key: 'keyword' },
    columnFilters: [
      {
        columnId: 'kind',
        searchKey: 'type',
        type: 'array',
        serialize: (value) => (Array.isArray(value) ? value[0] : undefined),
        deserialize: (value) =>
          typeof value === 'string' && value !== '' ? [value] : [],
      },
      {
        columnId: 'status',
        searchKey: 'status',
        type: 'array',
        serialize: (value) => (Array.isArray(value) ? value[0] : undefined),
        deserialize: (value) =>
          typeof value === 'string' && value !== '' ? [value] : [],
      },
    ],
  })

  const columns = useBillsColumns(allUsers)

  const { data, isLoading, isFetching } = useQuery({
    queryKey: [
      'bills',
      allUsers ? 'all' : 'self',
      pagination.pageIndex + 1,
      pagination.pageSize,
      globalFilter,
      search.type,
      search.status,
    ],
    queryFn: async () => {
      const response = await listBills({
        page: pagination.pageIndex + 1,
        pageSize: pagination.pageSize,
        keyword: globalFilter?.trim(),
        kind: search.type,
        status: search.status,
        all: allUsers,
      })
      if (!response.success || !response.data) {
        throw createServerError(response, t(BILL_ERROR_MESSAGES.LOAD_FAILED))
      }
      return {
        items: response.data.items ?? [],
        total: response.data.total ?? 0,
      }
    },
    placeholderData: (previous) => previous,
  })

  const bills = data?.items ?? []

  const { table } = useDataTable({
    data: bills,
    columns,
    globalFilter,
    columnFilters,
    pagination,
    totalCount: data?.total ?? 0,
    manualPagination: true,
    manualFiltering: true,
    globalFilterFn: () => true,
    onPaginationChange,
    onGlobalFilterChange,
    onColumnFiltersChange,
    ensurePageInRange,
  })

  const handleScopeChange = (value: string) => {
    navigate({
      search: (prev) => ({
        ...prev,
        scope: value === 'all' ? 'all' : undefined,
        page: undefined,
      }),
    })
  }

  return (
    <DataTablePage
      table={table}
      columns={columns}
      isLoading={isLoading}
      isFetching={isFetching}
      emptyTitle={t('No bills found')}
      emptyDescription={t('Your bills will appear here')}
      skeletonKeyPrefix='bills-skeleton'
      toolbarProps={{
        searchPlaceholder: t('Search by bill number...'),
        searchDebounceMs: 500,
        additionalSearch: isAdmin ? (
          <Select
            items={[
              { value: 'mine', label: t('Mine') },
              { value: 'all', label: t('All users') },
            ]}
            value={allUsers ? 'all' : 'mine'}
            onValueChange={(value) =>
              value !== null && handleScopeChange(value)
            }
          >
            <SelectTrigger
              className='h-9 w-[140px]'
              aria-label={t('Bill scope')}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent alignItemWithTrigger={false}>
              <SelectGroup>
                <SelectItem value='mine'>{t('Mine')}</SelectItem>
                <SelectItem value='all'>{t('All users')}</SelectItem>
              </SelectGroup>
            </SelectContent>
          </Select>
        ) : undefined,
        filters: [
          {
            columnId: 'kind',
            title: t('Bill Type'),
            singleSelect: true,
            options: BILL_KIND_FILTER_VALUES.map((value) => ({
              label: getBillKindLabel(value, t),
              value,
            })),
          },
          {
            columnId: 'status',
            title: t('Status'),
            singleSelect: true,
            options: BILL_STATUS_FILTER_VALUES.map((value) => ({
              label: t(getBillStatusConfig(value).labelKey),
              value,
            })),
          },
        ],
        onReset: () => {
          if (allUsers) handleScopeChange('mine')
        },
      }}
    />
  )
}
