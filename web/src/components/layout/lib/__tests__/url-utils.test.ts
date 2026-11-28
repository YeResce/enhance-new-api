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
import { describe, expect, it } from 'vitest'

import type { NavLink } from '../../types'
import { checkIsActive } from '../url-utils'

const billsItem: NavLink = { title: 'Bills', url: '/bills' }

describe('checkIsActive nested pages', () => {
  it('keeps the parent entry active on a nested detail page', () => {
    expect(checkIsActive('/bills/BILLSUB1?pay=success', billsItem)).toBe(true)
    expect(checkIsActive('/bills/BILLSUB1', billsItem)).toBe(true)
  })

  it('does not match a path that only shares a string prefix', () => {
    expect(checkIsActive('/billings', billsItem)).toBe(false)
  })

  it('keeps exact matching for unrelated pages', () => {
    expect(checkIsActive('/wallet', billsItem)).toBe(false)
  })
})
