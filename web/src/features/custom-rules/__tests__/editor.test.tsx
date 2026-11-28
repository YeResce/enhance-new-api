import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router'
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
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
import * as Blockly from 'blockly/core'
import { useState } from 'react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { SettingsPageProvider } from '@/features/system-settings/components/settings-page-context'
import { api } from '@/lib/api'

import { CustomRules } from '../index'
import type { RuleState } from '../types'

// jsdom has no canvas to normalize theme colors, so the workspace keeps
// Blockly's default palette.
vi.mock('@/lib/theme-color', () => ({ useThemeColor: () => undefined }))

const initial = (): RuleState => ({
  document: {
    policy: { version: 1, enabled: false, mode: 'monitor', rules: [] },
    layout: {},
  },
  revision: 'a'.repeat(64),
  load_error: false,
})

function Fixture() {
  const [actions, setActions] = useState<HTMLDivElement | null>(null)
  const [titleStatus, setTitleStatus] = useState<HTMLSpanElement | null>(null)
  return (
    <>
      <div ref={setActions} />
      <span ref={setTitleStatus} />
      <SettingsPageProvider
        actionsContainer={actions}
        titleStatusContainer={titleStatus}
      >
        <CustomRules />
      </SettingsPageProvider>
    </>
  )
}

async function renderRules() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  const router = createRouter({
    routeTree: createRootRoute({ component: Fixture }),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  })
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  )
  await waitFor(() =>
    expect(
      screen.getByRole('button', { name: 'Repeated device invitation check' })
    ).toBeEnabled()
  )
}

const addTemplate = async (name: string, summary: RegExp) => {
  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name }))
  await screen.findByText(summary)
}
const addEmailTemplate = () =>
  addTemplate('Block an email domain', /Email domain = example\.invalid/)
const addDeviceTemplate = () =>
  addTemplate(
    'Repeated device invitation check',
    /Device was used before = Yes/
  )

beforeEach(() => {
  vi.spyOn(api, 'get').mockResolvedValue({
    data: { success: true, data: initial() },
  })
  vi.spyOn(api, 'put').mockImplementation(async (_url, payload: unknown) => ({
    data: {
      success: true,
      data: {
        ...initial(),
        document: (payload as { document: RuleState['document'] }).document,
        revision: 'b'.repeat(64),
      },
    },
  }))
  vi.spyOn(SVGElement.prototype, 'getBoundingClientRect').mockReturnValue({
    x: 0,
    y: 0,
    width: 800,
    height: 600,
    top: 0,
    left: 0,
    right: 800,
    bottom: 600,
    toJSON: () => ({}),
  })
  Object.defineProperty(SVGElement.prototype, 'getBBox', {
    configurable: true,
    value: () => ({ x: 0, y: 0, width: 100, height: 30 }),
  })
  Object.defineProperty(SVGElement.prototype, 'getComputedTextLength', {
    configurable: true,
    value: () => 100,
  })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    measureText: () => ({
      width: 90,
      fontBoundingBoxAscent: 14,
      fontBoundingBoxDescent: 4,
    }),
  } as unknown as CanvasRenderingContext2D)
})
afterEach(() => vi.restoreAllMocks())

test('a template creates editable blocks and saves the observation configuration with its revision', async () => {
  const user = userEvent.setup()
  await renderRules()
  expect(screen.getByRole('combobox', { name: 'Mode' })).toHaveTextContent(
    'Observe only'
  )
  expect(screen.getByRole('combobox', { name: 'Event' })).toHaveTextContent(
    'Registration'
  )
  await addDeviceTemplate()
  await user.click(screen.getByRole('switch', { name: 'Enable custom rules' }))
  expect(screen.getByText('Unsaved changes')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Save Changes' }))
  await waitFor(() =>
    expect(api.put).toHaveBeenCalledWith(
      '/api/option/custom_rules',
      expect.objectContaining({
        revision: 'a'.repeat(64),
        document: expect.objectContaining({
          policy: expect.objectContaining({
            enabled: true,
            mode: 'monitor',
            rules: [
              expect.objectContaining({
                actions: [{ kind: 'deny_invitation' }],
              }),
            ],
          }),
        }),
      })
    )
  )
  await waitFor(() =>
    expect(screen.queryByText('Unsaved changes')).not.toBeInTheDocument()
  )
})

test('enforcement requires confirmation and sends no request before approval', async () => {
  const user = userEvent.setup()
  await renderRules()
  await addEmailTemplate()
  await user.click(screen.getByRole('switch', { name: 'Enable custom rules' }))
  await user.click(screen.getByRole('combobox', { name: 'Mode' }))
  await user.click(screen.getByRole('option', { name: 'Enforce rules' }))
  await user.click(screen.getByRole('button', { name: 'Save Changes' }))
  expect(api.put).not.toHaveBeenCalled()
  const dialog = await screen.findByRole('alertdialog')
  await user.click(within(dialog).getByRole('button', { name: 'Continue' }))
  await waitFor(() => expect(api.put).toHaveBeenCalled())
})

test('testing a draft does not save it or publish restrictions', async () => {
  const user = userEvent.setup()
  vi.spyOn(api, 'post').mockResolvedValue({
    data: {
      success: true,
      data: {
        mode: 'monitor',
        reject: true,
        challenge: false,
        deny_invitation: false,
        added_score: 0,
        rules: [],
      },
    },
  })
  await renderRules()
  await addEmailTemplate()
  await user.click(screen.getByRole('button', { name: 'Run test' }))
  await waitFor(() =>
    expect(api.post).toHaveBeenCalledWith(
      '/api/option/custom_rules/preview',
      expect.objectContaining({ scope: 'register' })
    )
  )
  expect(api.put).not.toHaveBeenCalled()
  await screen.findByText('No active rules for this event.')
  await user.click(screen.getByRole('combobox', { name: 'Event' }))
  await user.click(screen.getByRole('option', { name: 'Email verification' }))
  expect(
    screen.queryByText('No active rules for this event.')
  ).not.toBeInTheDocument()
})

test('saving prevents editing until the server has acknowledged the blocks', async () => {
  const user = userEvent.setup()
  let finish = () => {}
  vi.spyOn(api, 'put').mockImplementation(
    async (_url, payload: unknown) =>
      new Promise((resolve) => {
        finish = () =>
          resolve({
            data: {
              success: true,
              data: {
                ...initial(),
                document: (payload as { document: RuleState['document'] })
                  .document,
                revision: 'b'.repeat(64),
              },
            },
          })
      })
  )
  await renderRules()
  await addEmailTemplate()
  await user.click(screen.getByRole('button', { name: 'Save Changes' }))
  expect(screen.getByRole('combobox', { name: 'Mode' })).toBeDisabled()
  expect(
    screen.getByRole('button', { name: 'Repeated device invitation check' })
  ).toBeDisabled()
  finish()
  await waitFor(() =>
    expect(screen.getByRole('combobox', { name: 'Mode' })).toBeEnabled()
  )
})

test('a conflict keeps the draft and reload returns to the saved rules', async () => {
  const user = userEvent.setup()
  vi.spyOn(api, 'put').mockRejectedValue({
    response: {
      status: 409,
      data: {
        success: false,
        message: 'Rules changed elsewhere. Reload before saving.',
      },
    },
  })
  await renderRules()
  await addEmailTemplate()
  await user.click(screen.getByRole('button', { name: 'Save Changes' }))
  await waitFor(() => expect(api.put).toHaveBeenCalled())
  expect(
    screen.getByRole('region', { name: 'Rule blocks workspace' })
  ).toBeInTheDocument()
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Rules changed elsewhere'
  )
  expect(screen.getByRole('button', { name: 'Reload' })).toBeEnabled()
  await user.click(screen.getByRole('button', { name: 'Reload saved rules' }))
  const dialog = await screen.findByRole('alertdialog')
  await user.click(within(dialog).getByRole('button', { name: 'Continue' }))
  await waitFor(() => expect(api.get).toHaveBeenCalledTimes(2))
  await screen.findByText('No rules yet')
  expect(screen.getByRole('button', { name: 'Save Changes' })).toBeDisabled()
})

test('saving keeps the canvas instead of rebuilding it', async () => {
  const user = userEvent.setup()
  await renderRules()
  const canvas = screen.getByRole('region', { name: 'Rule blocks workspace' })
  await addEmailTemplate()
  await user.click(screen.getByRole('switch', { name: 'Enable custom rules' }))
  await user.click(screen.getByRole('button', { name: 'Save Changes' }))
  await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1))
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Save Changes' })).toBeDisabled()
  )
  expect(screen.getByRole('region', { name: 'Rule blocks workspace' })).toBe(
    canvas
  )
})

test('adding a template keeps the test parameters', async () => {
  const user = userEvent.setup()
  await renderRules()
  await user.click(
    screen.getByRole('button', { name: 'Simulation parameters' })
  )
  const address = screen.getByRole('textbox', { name: 'IP address' })
  await user.clear(address)
  await user.type(address, '198.51.100.7')
  await addEmailTemplate()
  expect(screen.getByRole('textbox', { name: 'IP address' })).toHaveValue(
    '198.51.100.7'
  )
})

test('undo and redo follow the canvas history', async () => {
  const user = userEvent.setup()
  await renderRules()
  const undo = () => screen.getByRole('button', { name: 'Undo' })
  const redo = () => screen.getByRole('button', { name: 'Redo' })
  expect(undo()).toBeDisabled()
  expect(redo()).toBeDisabled()
  await addEmailTemplate()
  expect(undo()).toBeEnabled()
  await user.click(undo())
  await screen.findByText('No rules yet')
  expect(redo()).toBeEnabled()
  await user.click(redo())
  await screen.findByText(/Email domain = example.invalid/)
})

test('an invalid draft can still switch the rules off after confirmation', async () => {
  const user = userEvent.setup()
  await renderRules()
  await addEmailTemplate()
  Blockly.getMainWorkspace()
    .getBlocksByType('rule_text')[0]
    .setFieldValue('fingerprint', 'FIELD')
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Enter a 64-character device fingerprint'
  )
  expect(screen.getByRole('button', { name: 'Run test' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Switch to JSON' })).toBeDisabled()
  await user.click(screen.getByRole('button', { name: 'Save Changes' }))
  const dialog = await screen.findByRole('alertdialog')
  expect(dialog).toHaveTextContent(
    'Turn off custom rules without saving the draft?'
  )
  await user.click(within(dialog).getByRole('button', { name: 'Continue' }))
  await waitFor(() =>
    expect(api.put).toHaveBeenCalledWith(
      '/api/option/custom_rules',
      expect.objectContaining({
        document: expect.objectContaining({
          policy: expect.objectContaining({ enabled: false, rules: [] }),
        }),
      })
    )
  )
  await screen.findByText('No rules yet')
})

test('invalid stored rules are reported on load', async () => {
  vi.spyOn(api, 'get').mockResolvedValue({
    data: { success: true, data: { ...initial(), load_error: true } },
  })
  await renderRules()
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Stored rules are invalid'
  )
})

test('the code view shows the rules as JSON and applies edits back to the blocks', async () => {
  const user = userEvent.setup()
  await renderRules()
  await addEmailTemplate()
  await user.click(screen.getByRole('button', { name: 'Switch to JSON' }))
  const editor = (await screen.findByRole('textbox', {
    name: 'Rule code',
  })) as HTMLTextAreaElement
  expect(editor.value).toContain('"name": "Block an email domain"')
  expect(
    screen.queryByRole('region', { name: 'Rule blocks workspace' })
  ).not.toBeInTheDocument()
  expect(
    screen.getByRole('button', { name: 'Repeated device invitation check' })
  ).toBeDisabled()
  expect(screen.getByRole('combobox', { name: 'Mode' })).toBeDisabled()
  fireEvent.input(editor, {
    target: {
      value: editor.value.replace('"mode": "monitor"', '"mode": "enforce"'),
    },
  })
  await user.click(screen.getByRole('button', { name: 'Switch to Visual' }))
  const dialog = await screen.findByRole('alertdialog')
  expect(dialog).toHaveTextContent('Switch to blocks and replace the canvas?')
  await user.click(
    within(dialog).getByRole('button', { name: 'Switch to Visual' })
  )
  await screen.findByRole('region', { name: 'Rule blocks workspace' })
  await screen.findByText(/Email domain = example.invalid/)
  expect(screen.getByRole('combobox', { name: 'Mode' })).toHaveTextContent(
    'Enforce rules'
  )
})

test('invalid code keeps the editor in code mode and blocks saving', async () => {
  const user = userEvent.setup()
  await renderRules()
  await addEmailTemplate()
  await user.click(screen.getByRole('button', { name: 'Switch to JSON' }))
  const editor = await screen.findByRole('textbox', { name: 'Rule code' })
  fireEvent.input(editor, { target: { value: '{"rules": ' } })
  expect(await screen.findByRole('alert')).toHaveTextContent('Invalid JSON')
  expect(
    screen.getByRole('button', { name: 'Switch to Visual' })
  ).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Save Changes' })).toBeDisabled()
})

test('a rule the server would reject is reported at its location in the code', async () => {
  const user = userEvent.setup()
  await renderRules()
  await addEmailTemplate()
  await user.click(screen.getByRole('button', { name: 'Switch to JSON' }))
  const editor = (await screen.findByRole('textbox', {
    name: 'Rule code',
  })) as HTMLTextAreaElement
  const policy = JSON.parse(editor.value) as {
    rules: { scope: string; actions: { kind: string }[] }[]
  }
  policy.rules[0].scope = 'oauth_register'
  policy.rules[0].actions = [{ kind: 'challenge' }]
  fireEvent.input(editor, {
    target: { value: JSON.stringify(policy, null, 2) },
  })
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Invalid rule code at rules[0].actions[0]'
  )
})
