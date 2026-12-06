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
import {
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
  type OnChangeFn,
  type PaginationState,
} from '@tanstack/react-table'

import {
  DataTablePagination,
  DataTableView,
  MobileCardList,
} from '@/components/data-table'
import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { LoadingState } from '@/components/loading-state'
import { useMediaQuery } from '@/hooks/use-media-query'

export function TeamDataList<T extends { id: number }>(props: {
  rows: T[]
  columns: ColumnDef<T>[]
  isPending: boolean
  isError: boolean
  retry: () => void
  emptyTitle?: string
  pagination?: {
    state: PaginationState
    onChange: OnChangeFn<PaginationState>
    total: number
  }
}) {
  const narrow = useMediaQuery('(width < 48rem)')
  // Keep the last known row count while fetching another page.
  const table = useReactTable({
    data: props.rows,
    columns: props.columns,
    getRowId: (row) => String(row.id),
    getCoreRowModel: getCoreRowModel(),
    state: props.pagination ? { pagination: props.pagination.state } : {},
    onPaginationChange: props.pagination?.onChange,
    rowCount: props.pagination?.total,
    manualPagination: true,
  })

  if (props.isError) {
    return <ErrorState className='min-h-0' onRetry={props.retry} />
  }

  return (
    <div className='min-w-0 space-y-3' aria-busy={props.isPending}>
      {props.isPending && <LoadingState />}
      {!props.isPending && props.rows.length === 0 && (
        <EmptyState title={props.emptyTitle} className='py-6' />
      )}
      {!props.isPending &&
        props.rows.length > 0 &&
        (narrow ? (
          <MobileCardList table={table} />
        ) : (
          <DataTableView table={table} />
        ))}
      {props.pagination &&
        (table.getPageCount() > 1 || table.getCanPreviousPage()) && (
          <DataTablePagination table={table} compact />
        )}
    </div>
  )
}
