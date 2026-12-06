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
export const DOCS_NAV = [
  { path: '/docs', label: 'Overview' },
  { path: '/docs/getting-started', label: 'Quick start' },
  { path: '/docs/models', label: 'Model integration' },
  { path: '/docs/billing', label: 'Billing' },
  { path: '/docs/subscriptions', label: 'Subscriptions' },
  { path: '/docs/teams', label: 'Teams & enterprise' },
  { path: '/docs/limits', label: 'Concurrency & rate limits' },
  { path: '/docs/api-reference', label: 'API reference' },
  { path: '/docs/faq', label: 'FAQ' },
] as const

export type DocsNavItem = (typeof DOCS_NAV)[number]

export function normalizeDocsPath(pathname: string): string {
  const normalized = pathname.replace(/\/+$/, '')
  return normalized.length > 0 ? normalized : '/'
}
