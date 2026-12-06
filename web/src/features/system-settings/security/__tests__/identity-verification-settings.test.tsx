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
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { api } from '@/lib/api'

import { SettingsPageProvider } from '../../components/settings-page-context'
import {
  identityVerificationDefaults,
  type IdentityVerificationOptions,
} from '../identity-verification-schema'
import { IdentityVerificationSection } from '../identity-verification-section'

function Fixture(props: { defaults: IdentityVerificationOptions }) {
  const [container, setContainer] = useState<HTMLDivElement | null>(null)
  return (
    <>
      <div ref={setContainer} />
      <SettingsPageProvider actionsContainer={container}>
        <IdentityVerificationSection defaultValues={props.defaults} />
      </SettingsPageProvider>
    </>
  )
}

async function renderSettings(
  defaults: IdentityVerificationOptions = identityVerificationDefaults
) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  const router = createRouter({
    routeTree: createRootRoute({
      component: () => <Fixture defaults={defaults} />,
    }),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  })
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  )
  await screen.findByRole('switch', {
    name: 'Enable real-name verification',
  })
}

beforeEach(() => {
  vi.spyOn(api, 'put').mockResolvedValue({ data: { success: true } })
})
afterEach(() => {
  vi.restoreAllMocks()
})

test('enabling without an endpoint is rejected before any option is saved', async () => {
  const user = userEvent.setup()
  await renderSettings()
  await user.click(
    screen.getByRole('switch', { name: 'Enable real-name verification' })
  )
  await user.click(screen.getByRole('button', { name: 'Save Changes' }))
  await waitFor(() =>
    expect(
      screen.getByText(
        'Enter the identity verification endpoint before enabling the feature'
      )
    ).toBeInTheDocument()
  )
  expect(api.put).not.toHaveBeenCalled()
})

test('selected restricted actions are saved as a JSON array string', async () => {
  const user = userEvent.setup()
  await renderSettings()
  await user.click(screen.getByLabelText('API calls'))
  await user.click(screen.getByLabelText('Daily check-in'))
  await user.click(screen.getByRole('button', { name: 'Save Changes' }))
  await waitFor(() =>
    expect(api.put).toHaveBeenCalledWith('/api/option/', {
      key: 'identity_verification_setting.restricted_actions',
      value: JSON.stringify(['api_call', 'checkin']),
    })
  )
})

test('the master switch is saved after the provider fields it depends on', async () => {
  const user = userEvent.setup()
  await renderSettings()
  fireEvent.change(screen.getByRole('textbox', { name: 'Endpoint' }), {
    target: { value: 'https://verify.example.com/api' },
  })
  fireEvent.change(
    screen.getByRole('textbox', { name: 'Response success path' }),
    {
      target: { value: 'code' },
    }
  )
  await user.click(
    screen.getByRole('switch', { name: 'Enable real-name verification' })
  )
  await user.click(screen.getByRole('button', { name: 'Save Changes' }))
  await waitFor(() => expect(api.put).toHaveBeenCalledTimes(3))
  const keys = vi
    .mocked(api.put)
    .mock.calls.map(([, body]) => (body as { key: string }).key)
  expect(keys).toEqual([
    'identity_verification_setting.endpoint',
    'identity_verification_setting.success_path',
    'identity_verification_setting.enabled',
  ])
  expect(api.put).toHaveBeenLastCalledWith('/api/option/', {
    key: 'identity_verification_setting.enabled',
    value: true,
  })
})

test('a configured secret shows the keep placeholder and blank secrets are not saved', async () => {
  const user = userEvent.setup()
  await renderSettings({
    ...identityVerificationDefaults,
    'identity_verification_setting.endpoint': 'https://verify.example.com/api',
    'identity_verification_setting.success_path': 'code',
    'identity_verification_setting.api_key_configured': true,
  })
  expect(screen.getByLabelText('API key')).toHaveAttribute(
    'placeholder',
    'Configured; leave blank to keep it'
  )
  fireEvent.change(screen.getByRole('textbox', { name: 'Endpoint' }), {
    target: { value: 'https://verify.example.com/v2' },
  })
  await user.click(screen.getByRole('button', { name: 'Save Changes' }))
  await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1))
  expect(api.put).toHaveBeenCalledWith('/api/option/', {
    key: 'identity_verification_setting.endpoint',
    value: 'https://verify.example.com/v2',
  })
})

test('the APISpace preset fills the provider fields and saves them', async () => {
  const user = userEvent.setup()
  await renderSettings()
  await user.click(screen.getByLabelText('Provider preset'))
  await user.click(
    await screen.findByRole('option', {
      name: 'APISpace ID verification (two elements)',
    })
  )
  await user.click(screen.getByRole('button', { name: 'Save Changes' }))
  await waitFor(() => expect(api.put).toHaveBeenCalled())
  const values = Object.fromEntries(
    vi.mocked(api.put).mock.calls.map(([, body]) => {
      const request = body as { key: string; value: unknown }
      return [request.key, request.value]
    })
  )
  expect(values['identity_verification_setting.provider_name']).toBe('APISpace')
  expect(values['identity_verification_setting.endpoint']).toBe(
    'https://eolink.o.apispace.com/identity-two/name_number'
  )
  expect(values['identity_verification_setting.content_type']).toBe(
    'application/x-www-form-urlencoded'
  )
  expect(values['identity_verification_setting.body_template']).toBe(
    'realname={{name}}&idcard={{id_number}}'
  )
  expect(values['identity_verification_setting.api_key_header']).toBe(
    'X-APISpace-Token'
  )
  expect(values['identity_verification_setting.success_path']).toBe(
    'data.valid'
  )
  expect(values['identity_verification_setting.success_values']).toBe('true')
})

test('enterprise verification saves its own endpoint and response mapping', async () => {
  const user = userEvent.setup()
  await renderSettings()
  await user.click(
    screen.getByRole('switch', { name: 'Enable enterprise verification' })
  )
  fireEvent.change(
    screen.getByRole('textbox', { name: 'Enterprise endpoint' }),
    {
      target: { value: 'https://verify.example.com/enterprise' },
    }
  )
  fireEvent.change(
    screen.getByRole('textbox', { name: 'Enterprise response success path' }),
    { target: { value: 'data.valid' } }
  )
  await user.click(screen.getByRole('button', { name: 'Save Changes' }))
  await waitFor(() => expect(api.put).toHaveBeenCalled())
  const values = Object.fromEntries(
    vi.mocked(api.put).mock.calls.map(([, body]) => {
      const request = body as { key: string; value: unknown }
      return [request.key, request.value]
    })
  )
  expect(values['identity_verification_setting.enterprise_enabled']).toBe(true)
  expect(values['identity_verification_setting.enterprise_endpoint']).toBe(
    'https://verify.example.com/enterprise'
  )
  expect(values['identity_verification_setting.enterprise_success_path']).toBe(
    'data.valid'
  )
})

test('the APISpace enterprise preset fills its four-element request and response mapping', async () => {
  const user = userEvent.setup()
  await renderSettings()
  await user.click(screen.getByLabelText('Enterprise provider preset'))
  await user.click(
    await screen.findByRole('option', {
      name: 'APISpace enterprise verification (four elements)',
    })
  )
  await user.click(
    screen.getByRole('switch', { name: 'Enable enterprise verification' })
  )
  await user.click(screen.getByRole('button', { name: 'Save Changes' }))
  await waitFor(() => expect(api.put).toHaveBeenCalled())
  const values = Object.fromEntries(
    vi.mocked(api.put).mock.calls.map(([, body]) => {
      const request = body as { key: string; value: unknown }
      return [request.key, request.value]
    })
  )
  expect(values['identity_verification_setting.provider_name']).toBe('APISpace')
  expect(values['identity_verification_setting.api_key_header']).toBe(
    'X-APISpace-Token'
  )
  expect(values['identity_verification_setting.enterprise_endpoint']).toBe(
    'https://eolink.o.apispace.com/gsxx/business-four-auth'
  )
  expect(values['identity_verification_setting.enterprise_content_type']).toBe(
    'application/x-www-form-urlencoded'
  )
  expect(values['identity_verification_setting.enterprise_body_template']).toBe(
    'entName={{enterprise_name}}&legalPerName={{legal_person_name}}&creditCode={{credit_code}}&idNum={{legal_person_id_number}}'
  )
  expect(values['identity_verification_setting.enterprise_success_path']).toBe(
    'code=200000,data.companyNameMatch,data.creditCodeMatch,data.legalPerNameMatch,data.idNoMatch'
  )
  expect(
    values['identity_verification_setting.enterprise_success_values']
  ).toBe('1')
})

test('the APISpace enterprise connection test sends all four sample values', async () => {
  const user = userEvent.setup()
  const post = vi.spyOn(api, 'post').mockResolvedValue({
    data: { success: true, data: { matched: true, http_status: 200 } },
  })
  await renderSettings()
  await user.click(screen.getByLabelText('Enterprise provider preset'))
  await user.click(
    await screen.findByRole('option', {
      name: 'APISpace enterprise verification (four elements)',
    })
  )
  await user.click(
    screen.getByRole('switch', { name: 'Enable enterprise verification' })
  )
  await user.click(screen.getByRole('button', { name: 'Save Changes' }))
  await waitFor(() => expect(api.put).toHaveBeenCalled())
  await waitFor(() =>
    expect(screen.queryByText('Unsaved changes')).not.toBeInTheDocument()
  )
  await user.click(
    screen.getByRole('combobox', { name: 'Test verification type' })
  )
  await user.click(
    await screen.findByRole('option', { name: 'Enterprise verification' })
  )
  fireEvent.change(screen.getByPlaceholderText('Sample enterprise name'), {
    target: { value: '示例科技有限公司' },
  })
  fireEvent.change(
    screen.getByPlaceholderText('Sample unified social credit code'),
    { target: { value: '91350100M000100Y43' } }
  )
  fireEvent.change(
    screen.getByRole('textbox', { name: 'Sample legal representative name' }),
    { target: { value: '张三' } }
  )
  fireEvent.change(
    screen.getByRole('textbox', {
      name: 'Sample legal representative ID number',
    }),
    { target: { value: '11010519491231002X' } }
  )
  await user.click(screen.getByRole('button', { name: 'Send test request' }))
  await waitFor(() =>
    expect(post).toHaveBeenCalledWith(
      '/api/option/identity_verification/test',
      {
        verification_type: 'enterprise',
        enterprise_name: '示例科技有限公司',
        credit_code: '91350100M000100Y43',
        legal_person_name: '张三',
        legal_person_id_number: '11010519491231002X',
      }
    )
  )
})
