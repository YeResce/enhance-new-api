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
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import type { ComponentType, ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'

import { ApiReference } from '../components/sections/api-reference'
import { Billing } from '../components/sections/billing'
import { Faq } from '../components/sections/faq'
import { Limits } from '../components/sections/limits'
import { ModelIntegration } from '../components/sections/model-integration'
import { QuickStart } from '../components/sections/quick-start'
import { Subscriptions } from '../components/sections/subscriptions'
import { Teams } from '../components/sections/teams'
import { DocsHome } from '../docs-home'

vi.mock('@tanstack/react-router', () => ({
  Link: (props: { to?: string; children?: ReactNode; className?: string }) => (
    <a href={props.to} className={props.className}>
      {props.children}
    </a>
  ),
}))

vi.mock('@/hooks/use-status', () => ({
  useStatus: () => ({
    status: { server_address: 'https://api.example.test' },
    loading: false,
    error: null,
  }),
}))

vi.mock('../components/docs-code', () => ({
  DocsCode: (props: { code: string; title?: string }) => (
    <pre data-testid='docs-code'>{props.code}</pre>
  ),
}))

function renderPage(Page: ComponentType) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <QueryClientProvider client={queryClient}>
      <Page />
    </QueryClientProvider>
  )
}

describe('docs pages', () => {
  it('renders the documentation home with the hero and overview', () => {
    renderPage(DocsHome)
    expect(
      screen.getByRole('heading', { level: 1, name: 'Documentation' })
    ).toBeVisible()
    expect(
      screen.getByRole('heading', { level: 2, name: 'Overview' })
    ).toBeVisible()
  })

  const pages: [string, ComponentType][] = [
    ['Quick start', QuickStart],
    ['Model integration', ModelIntegration],
    ['Billing', Billing],
    ['Subscriptions', Subscriptions],
    ['Teams & enterprise', Teams],
    ['Concurrency & rate limits', Limits],
    ['API reference', ApiReference],
    ['FAQ', Faq],
  ]

  it.each(pages)('%s page renders its own title', (title, Page) => {
    renderPage(Page)
    expect(screen.getByRole('heading', { level: 1, name: title })).toBeVisible()
  })
})
