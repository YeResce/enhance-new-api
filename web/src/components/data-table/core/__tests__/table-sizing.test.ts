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
import type { Table } from '@tanstack/react-table'
import { describe, expect, it } from 'vitest'

import { getTableSizeStyle } from '../table-sizing'

function tableWithColumns(sizes: number[]): Table<unknown> {
  const columns = sizes.map((size, index) => ({
    id: `col-${index}`,
    getSize: () => size,
  }))

  return { getVisibleLeafColumns: () => columns } as unknown as Table<unknown>
}

describe('getTableSizeStyle', () => {
  it('fits the container instead of demanding the raw column-size total', () => {
    const style = getTableSizeStyle(
      tableWithColumns([260, 260, 220, 220, 220, 220])
    )

    // Six columns × 76px floor = 456px, far below the 1400px size total, so the
    // table fills the container and its columns shrink proportionally.
    expect(style.minWidth).toBe('max(100%, 456px)')
    expect(style.width).toBe('100%')
  })

  it('keeps a readable floor for very wide tables', () => {
    const style = getTableSizeStyle(
      tableWithColumns(Array.from({ length: 14 }, () => 150))
    )

    expect(style.minWidth).toBe('max(100%, 1064px)')
  })
})
