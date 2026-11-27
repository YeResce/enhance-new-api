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
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import { QuickAccess } from '../quick-access'

afterEach(() => {
  cleanup()
})

async function renderQuickAccess(isAdmin: boolean) {
  const router = createRouter({
    routeTree: createRootRoute({
      component: () => <QuickAccess isAdmin={isAdmin} />,
    }),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  })
  await router.load()
  return render(<RouterProvider router={router} />)
}

describe('overview quick access', () => {
  it('shows only self-service tools to a regular user', async () => {
    await renderQuickAccess(false)

    expect(screen.getByRole('link', { name: /API Keys/ })).toHaveAttribute(
      'href',
      '/keys'
    )
    expect(screen.getByRole('link', { name: /Playground/ })).toBeVisible()
    expect(screen.queryByRole('link', { name: /Channels/ })).toBeNull()
    expect(screen.queryByRole('link', { name: /Users/ })).toBeNull()
  })

  it('adds the admin-only destinations for an administrator', async () => {
    await renderQuickAccess(true)

    expect(screen.getByRole('link', { name: /Channels/ })).toHaveAttribute(
      'href',
      '/channels'
    )
    expect(screen.getByRole('link', { name: /Users/ })).toHaveAttribute(
      'href',
      '/users'
    )
  })
})
