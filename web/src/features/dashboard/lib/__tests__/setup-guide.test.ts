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

import type { ApiKey } from '@/features/keys/types'

import {
  buildCurlCommand,
  formatDisplayKey,
  getPreferredKey,
  normalizeEndpoint,
} from '../setup-guide'

const key = (overrides: Partial<ApiKey>): ApiKey =>
  ({
    id: 1,
    name: 'Key',
    key: 'masked',
    status: 1,
    ...overrides,
  }) as ApiKey

describe('normalizeEndpoint', () => {
  it('falls back to the page origin with the chat completions path', () => {
    expect(normalizeEndpoint()).toBe(
      `${window.location.origin}/v1/chat/completions`
    )
    expect(normalizeEndpoint('   ')).toBe(
      `${window.location.origin}/v1/chat/completions`
    )
  })

  it('appends /v1/chat/completions to a bare host', () => {
    expect(normalizeEndpoint('https://gw.example.com')).toBe(
      'https://gw.example.com/v1/chat/completions'
    )
  })

  it('extends an existing /v1 base with the chat completions path', () => {
    expect(normalizeEndpoint('https://gw.example.com/v1/')).toBe(
      'https://gw.example.com/v1/chat/completions'
    )
  })

  it('keeps a full chat completions endpoint as configured', () => {
    expect(normalizeEndpoint('https://gw.example.com/v1/chat/completions/')).toBe(
      'https://gw.example.com/v1/chat/completions'
    )
  })
})

describe('getPreferredKey', () => {
  it('prefers an enabled key over a disabled one', () => {
    const disabled = key({ id: 1, status: 2 })
    const enabled = key({ id: 2, status: 1 })
    expect(getPreferredKey([disabled, enabled])).toBe(enabled)
  })

  it('falls back to the first key and to null without keys', () => {
    const only = key({ id: 7, status: 2 })
    expect(getPreferredKey([only])).toBe(only)
    expect(getPreferredKey([])).toBeNull()
  })
})

describe('formatDisplayKey', () => {
  it('returns the sk placeholder without a key', () => {
    expect(formatDisplayKey()).toBe('sk-...')
    expect(formatDisplayKey('')).toBe('sk-...')
  })

  it('keeps short keys verbatim', () => {
    expect(formatDisplayKey('sk-abc123')).toBe('sk-abc123')
  })

  it('masks long keys to the first seven and last four characters', () => {
    const long = `sk-${'a'.repeat(30)}`
    expect(formatDisplayKey(long)).toBe(
      `${long.slice(0, 7)}...${long.slice(-4)}`
    )
  })
})

describe('buildCurlCommand', () => {
  it('builds a curl request with the endpoint, bearer key and model', () => {
    const curl = buildCurlCommand({
      endpoint: 'https://gw.example.com/v1/chat/completions',
      apiKey: 'sk-test',
      model: 'gpt-4o-mini',
    })
    expect(curl).toContain(
      'curl https://gw.example.com/v1/chat/completions \\'
    )
    expect(curl).toContain('Authorization: Bearer sk-test')
    expect(curl).toContain(`"model":"gpt-4o-mini"`)
    expect(curl.split('\n')).toHaveLength(4)
  })
})
