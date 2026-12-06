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

import { resolveApiBaseUrl } from '../lib/base-url'

describe('resolveApiBaseUrl', () => {
  it('uses the configured server address without a trailing slash', () => {
    expect(
      resolveApiBaseUrl({ server_address: 'https://api.example.test/' })
    ).toBe('https://api.example.test')
  })

  it('falls back to the browser origin when no address is configured', () => {
    expect(resolveApiBaseUrl({})).toBe(window.location.origin)
    expect(resolveApiBaseUrl(null)).toBe(window.location.origin)
    expect(resolveApiBaseUrl({ server_address: '   ' })).toBe(
      window.location.origin
    )
  })
})
