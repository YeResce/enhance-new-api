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
import type { Table as TanstackTable } from '@tanstack/react-table'
import type * as React from 'react'

/**
 * Smallest readable column width used as the table's overflow guard.
 *
 * Column definitions still decide the *proportion* of the available width
 * (the colgroup emits percentages), but the table no longer demands its raw
 * column-size total. At that total every data table forced a horizontal
 * scrollbar even on a 1440px screen, which hid columns the user never asked
 * to hide. The guard keeps that scroll behaviour only for genuinely narrow
 * viewports, where squeezing below ~76px per column would make values
 * unreadable.
 */
const MIN_COLUMN_WIDTH_PX = 76

export function getTableSizeStyle<TData>(
  table: TanstackTable<TData>
): React.CSSProperties {
  const columnCount = table.getVisibleLeafColumns().length

  return {
    minWidth: `max(100%, ${columnCount * MIN_COLUMN_WIDTH_PX}px)`,
    tableLayout: 'auto',
    width: '100%',
  }
}
