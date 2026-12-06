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
const FALLBACK_BASE_URL = 'https://api.example.com'

/**
 * Resolves the public API origin shown in the documentation samples.
 *
 * The administrator-configured `ServerAddress` wins; otherwise the browser
 * origin is used so copy-pasted samples hit the site the reader is on.
 */
export function resolveApiBaseUrl(status: unknown): string {
  const raw = (status as Record<string, unknown> | null | undefined)
    ?.server_address
  if (typeof raw === 'string' && raw.trim().length > 0) {
    return raw.trim().replace(/\/+$/, '')
  }
  if (typeof window !== 'undefined') {
    return window.location.origin
  }
  return FALLBACK_BASE_URL
}
