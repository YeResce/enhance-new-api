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
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../dropdown-menu'
import {
  Sidebar,
  SidebarContent,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
} from '../sidebar'

function CollapsedSidebar(props: { children: React.ReactNode }) {
  return (
    <SidebarProvider defaultOpen={false}>
      <Sidebar collapsible='icon'>
        <SidebarContent>
          <SidebarMenu>
            <SidebarMenuItem>{props.children}</SidebarMenuItem>
          </SidebarMenu>
        </SidebarContent>
      </Sidebar>
    </SidebarProvider>
  )
}

describe('collapsed sidebar', () => {
  it('keeps an icon link named when its visible text is hidden', () => {
    render(
      <CollapsedSidebar>
        <SidebarMenuButton tooltip='Dashboard' render={<a href='/dashboard' />}>
          <svg aria-hidden='true' />
          <span hidden>Dashboard</span>
        </SidebarMenuButton>
      </CollapsedSidebar>
    )

    expect(screen.getByRole('link', { name: 'Dashboard' })).toHaveAttribute(
      'href',
      '/dashboard'
    )
  })

  it('keeps an icon button named and operable from the keyboard', async () => {
    const user = userEvent.setup()
    const onClick = vi.fn()
    render(
      <CollapsedSidebar>
        <SidebarMenuButton tooltip='Chat' onClick={onClick}>
          <svg aria-hidden='true' />
          <span hidden>Chat</span>
          <svg aria-hidden='true' />
        </SidebarMenuButton>
      </CollapsedSidebar>
    )

    const button = screen.getByRole('button', { name: 'Chat' })
    button.focus()
    await user.keyboard('{Enter}')

    expect(button).toHaveFocus()
    expect(onClick).toHaveBeenCalledOnce()
    expect(button).toHaveClass(
      'group-data-[collapsible=icon]:[&>svg:not(:first-child)]:hidden'
    )
  })

  it('opens a composed dropdown from an icon trigger with the keyboard', async () => {
    const user = userEvent.setup()
    render(
      <CollapsedSidebar>
        <DropdownMenu>
          <DropdownMenuTrigger render={<SidebarMenuButton tooltip='Chat' />}>
            <svg aria-hidden='true' />
            <span hidden>Chat</span>
            <svg aria-hidden='true' />
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuItem>Chat preset</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </CollapsedSidebar>
    )

    const trigger = screen.getByRole('button', { name: 'Chat' })
    trigger.focus()
    await user.keyboard('{Enter}')

    expect(
      await screen.findByRole('menuitem', { name: 'Chat preset' })
    ).toBeVisible()
    expect(trigger).toHaveAttribute('aria-expanded', 'true')
    await user.keyboard('{Escape}')
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    expect(trigger).toHaveFocus()
  })

  it('preserves an explicit accessible label and disabled state', async () => {
    const user = userEvent.setup()
    const onClick = vi.fn()
    render(
      <CollapsedSidebar>
        <SidebarMenuButton
          tooltip='Chat'
          aria-label='Open chat presets'
          disabled
          onClick={onClick}
        >
          <svg aria-hidden='true' />
          <span hidden>Chat</span>
        </SidebarMenuButton>
      </CollapsedSidebar>
    )

    const button = screen.getByRole('button', { name: 'Open chat presets' })
    expect(button).toBeDisabled()
    await user.click(button)
    expect(onClick).not.toHaveBeenCalled()
  })

  it('allows vertical scrolling in icon mode so lower menu entries stay reachable', () => {
    const { container } = render(
      <CollapsedSidebar>
        <SidebarMenuButton tooltip='Settings'>Settings</SidebarMenuButton>
      </CollapsedSidebar>
    )

    const content = container.querySelector('[data-slot="sidebar-content"]')
    expect(content).toHaveClass('overflow-x-hidden', 'overflow-y-auto')
    expect(content).not.toHaveClass(
      'group-data-[collapsible=icon]:overflow-hidden'
    )
  })
})
