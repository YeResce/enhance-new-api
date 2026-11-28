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
import { webcrypto } from 'node:crypto'

import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { collectRegistrationFingerprint } from '../registration-fingerprint'

beforeEach(() => {
  vi.stubGlobal('crypto', webcrypto)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

test('identical browser signals produce the same digest without storing an identifier', async () => {
  localStorage.clear()
  const first = await collectRegistrationFingerprint()
  expect(first).toMatch(/^[0-9a-f]{64}$/)
  expect(await collectRegistrationFingerprint()).toBe(first)
  expect(localStorage.length).toBe(0)
})

test('changing the browser user agent changes the digest', async () => {
  const before = await collectRegistrationFingerprint()
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Another browser')
  expect(await collectRegistrationFingerprint()).not.toBe(before)
})

test('blocked canvas and GPU reads still produce a bounded digest', async () => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => {
    throw new Error('privacy protection')
  })
  expect(await collectRegistrationFingerprint()).toMatch(/^[0-9a-f]{64}$/)
})

test('an unavailable cryptographic API sends no fabricated identifier', async () => {
  vi.stubGlobal('crypto', {})
  expect(await collectRegistrationFingerprint()).toBe('')
})
