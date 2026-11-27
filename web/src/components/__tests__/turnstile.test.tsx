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
import { act, fireEvent, render } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'

import { Turnstile } from '../turnstile'

afterEach(() => {
  delete window.turnstile
  document.querySelector('#cf-turnstile')?.remove()
})

test('callbacks use current handlers without replacing an active challenge', () => {
  let callback: (token: string) => void = () => undefined
  const remove = vi.fn()
  const renderWidget = vi.fn(
    (_element: HTMLElement, options: Record<string, unknown>) => {
      callback = options.callback as (token: string) => void
      return 'active-widget'
    }
  )
  window.turnstile = { render: renderWidget, remove }
  const first = vi.fn(),
    latest = vi.fn()
  const view = render(<Turnstile siteKey='site' onVerify={first} />)
  view.rerender(<Turnstile siteKey='site' onVerify={latest} />)
  act(() => callback('verified-token'))
  expect(latest).toHaveBeenCalledWith('verified-token')
  expect(first).not.toHaveBeenCalled()
  expect(renderWidget).toHaveBeenCalledTimes(1)
  view.unmount()
  expect(remove).toHaveBeenCalledWith('active-widget')
})

test('a remounted challenge subscribes to the shared script while it is loading', () => {
  const verify = vi.fn()
  const first = render(<Turnstile siteKey='site' onVerify={verify} />)
  const script = document.querySelector('#cf-turnstile')
  if (!script) throw new Error('Turnstile script is missing')
  first.unmount()
  render(<Turnstile siteKey='site' onVerify={verify} />)
  const widget = vi.fn(() => 'fresh-widget')
  window.turnstile = { render: widget }
  fireEvent.load(script)
  expect(widget).toHaveBeenCalledTimes(1)
})

test('expired and failed verification clear the parent token', () => {
  let options: Record<string, unknown> = {}
  window.turnstile = {
    render: (_element, value) => {
      options = value
      return 'widget'
    },
  }
  const expire = vi.fn()
  render(<Turnstile siteKey='site' onVerify={vi.fn()} onExpire={expire} />)
  act(() => (options['expired-callback'] as () => void)())
  act(() => (options['error-callback'] as () => void)())
  expect(expire).toHaveBeenCalledTimes(2)
})
