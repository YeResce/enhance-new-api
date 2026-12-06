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
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { api } from '@/lib/api'
import { useAuthStore } from '@/stores/auth-store'
import { useIdentityVerificationGate } from '@/stores/identity-verification-store'

import { AccountRestrictionBoundary } from '../account-restriction-boundary'
import { IdentityVerificationCard } from '../identity-verification-card'
import { IdentityVerificationGate } from '../identity-verification-gate'

const navigate = vi.hoisted(() => vi.fn())
vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  useNavigate: () => navigate,
}))

const validEnterpriseCreditCode = '91350100M000100Y43'
const validLegalRepresentativeName = '张三'
const validLegalRepresentativeIdNumber = '11010519491231002X'

const unverifiedStatus = {
  enabled: true,
  verified: false,
  types: ['personal', 'enterprise'],
  restricted_actions: ['api_call', 'token_create'],
  provider: 'Example',
}

const verifiedStatus = {
  enabled: true,
  verified: true,
  types: ['personal', 'enterprise'],
  verification_type: 'personal',
  restricted_actions: ['api_call', 'token_create'],
  provider: 'Example',
  name_masked: '张*',
  id_number_masked: '110***********002X',
  verified_at: 1_700_000_000,
}

function renderCard() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return render(
    <QueryClientProvider client={client}>
      <IdentityVerificationCard />
      <IdentityVerificationGate />
    </QueryClientProvider>
  )
}

beforeEach(() => {
  navigate.mockClear()
  useAuthStore.getState().auth.setUser({
    id: 7,
    username: 'user-7',
    role: 1,
  })
  useIdentityVerificationGate.setState({
    promptOpen: false,
    sheetOpen: false,
    action: '',
  })
})

test('each restricted login prompts for personal verification and keeps the notice after dismissal', async () => {
  const user = userEvent.setup()
  vi.spyOn(api, 'get').mockImplementation(async (url) => {
    if (url === '/api/notifications') {
      return {
        data: {
          success: true,
          data: [
            {
              kind: 'identity_requirement',
              title: { en: 'Real-name verification required' },
              content: {
                en: 'Complete personal real-name verification to restore account access.',
              },
            },
          ],
        },
      }
    }
    const data =
      url === '/api/user/self/account-restrictions'
        ? [{ type: 'identity', request_id: 21 }]
        : { ...unverifiedStatus, types: ['personal'] }
    return { data: { success: true, data } }
  })
  vi.spyOn(api, 'post').mockResolvedValue({
    data: {
      success: true,
      data: { ...verifiedStatus, reauthentication_required: true },
    },
  })
  const renderRestricted = () =>
    render(
      <QueryClientProvider
        client={
          new QueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <AccountRestrictionBoundary>
          Dashboard features
        </AccountRestrictionBoundary>
      </QueryClientProvider>
    )
  const firstLogin = renderRestricted()
  const prompt = await screen.findByRole('alertdialog', {
    name: 'Real-name verification required',
  })
  await user.click(within(prompt).getByRole('button', { name: 'Cancel' }))
  expect(screen.getByRole('status')).toHaveTextContent(
    'Real-name verification required'
  )
  expect(screen.queryByText('Dashboard features')).not.toBeInTheDocument()
  firstLogin.unmount()

  renderRestricted()
  const nextPrompt = await screen.findByRole('alertdialog', {
    name: 'Real-name verification required',
  })
  await user.click(
    within(nextPrompt).getByRole('button', { name: 'Verify now' })
  )
  await user.click(
    await screen.findByRole('button', { name: /Personal verification/ })
  )
  await user.type(
    screen.getByRole('textbox', { name: 'Real name' }),
    'Test User'
  )
  await user.type(
    screen.getByRole('textbox', { name: 'ID number' }),
    validLegalRepresentativeIdNumber
  )
  await user.click(screen.getByRole('button', { name: 'Submit verification' }))
  await waitFor(() =>
    expect(navigate).toHaveBeenCalledWith({ to: '/sign-in', replace: true })
  )
})

afterEach(() => {
  useAuthStore.getState().auth.setUser(null)
  vi.restoreAllMocks()
})

test('a banned user sees email appeals with their username and ban ID', async () => {
  const get = vi.spyOn(api, 'get').mockResolvedValue({
    data: {
      success: true,
      data: [
        {
          type: 'ban',
          request_id: 42,
          reason: 'Policy violation',
          ticket_id: 5,
        },
      ],
    },
  })
  const post = vi.spyOn(api, 'post')

  render(
    <QueryClientProvider client={new QueryClient()}>
      <AccountRestrictionBoundary>
        Dashboard features
      </AccountRestrictionBoundary>
    </QueryClientProvider>
  )
  expect(
    await screen.findByRole('heading', { level: 1, name: 'Account banned' })
  ).toBeInTheDocument()
  const reason = screen.getByRole('region', { name: 'Ban reason' })
  expect(reason).toHaveTextContent('Policy violation')
  expect(screen.getByText('Username')).toBeInTheDocument()
  expect(screen.getByText('user-7')).toBeInTheDocument()
  expect(screen.getByText('Ban ID')).toBeInTheDocument()
  expect(screen.getByText('42')).toBeInTheDocument()
  const appeal = screen.getByRole('region', { name: 'Account ban appeal' })
  expect(screen.queryByText('Dashboard features')).not.toBeInTheDocument()
  const emailList = within(appeal).getByRole('list')
  expect(within(emailList).getAllByRole('listitem')).toHaveLength(2)
  const userAppealEmail = within(emailList).getByRole('link', {
    name: 'support@magicpixel.top',
  })
  expect(userAppealEmail).toHaveAttribute(
    'href',
    'mailto:support@magicpixel.top'
  )
  expect(userAppealEmail).toHaveClass('whitespace-nowrap')
  const enterpriseAppealEmail = within(emailList).getByRole('link', {
    name: 'enterprise-support@magicpixel.top',
  })
  expect(enterpriseAppealEmail).toHaveAttribute(
    'href',
    'mailto:enterprise-support@magicpixel.top'
  )
  expect(enterpriseAppealEmail).toHaveClass('whitespace-nowrap')
  const legalLinks = screen.getByRole('navigation', {
    name: 'User Agreement and Privacy Policy',
  })
  expect(
    within(legalLinks).getByRole('link', { name: 'User Agreement' })
  ).toHaveAttribute('href', '/user-agreement')
  expect(
    within(legalLinks).getByRole('link', { name: 'Privacy Policy' })
  ).toHaveAttribute('href', '/privacy-policy')
  expect(get).toHaveBeenCalledTimes(1)
  expect(post).not.toHaveBeenCalled()
})

test('a ban and required verification remain visible together', async () => {
  const user = userEvent.setup()
  vi.spyOn(api, 'get').mockImplementation(async (path) => {
    const restrictionPath = '/api/user/self/account-restrictions'
    if (path === restrictionPath) {
      return {
        data: {
          success: true,
          data: [
            {
              type: 'ban',
              request_id: 42,
              reason: 'Policy violation',
            },
            { type: 'identity', request_id: 21 },
          ],
        },
      }
    }
    return { data: { success: true, data: [] } }
  })

  render(
    <QueryClientProvider client={new QueryClient()}>
      <AccountRestrictionBoundary>
        Dashboard features
      </AccountRestrictionBoundary>
    </QueryClientProvider>
  )
  const prompt = await screen.findByRole('alertdialog', {
    name: 'Real-name verification required',
  })
  await user.click(within(prompt).getByRole('button', { name: 'Cancel' }))

  expect(
    screen.getByRole('heading', { level: 1, name: 'Account banned' })
  ).toBeInTheDocument()
  const appeal = screen.getByRole('region', { name: 'Account ban appeal' })
  expect(
    within(appeal).getByRole('link', { name: 'support@magicpixel.top' })
  ).toBeInTheDocument()
  expect(
    screen.getByText('Real-name verification required')
  ).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Verify now' })).toBeInTheDocument()
})

test('an unverified user sees the restricted actions and can submit personal verification', async () => {
  const user = userEvent.setup()
  let verified = false
  vi.spyOn(api, 'get').mockImplementation(async () => ({
    data: {
      success: true,
      data: verified ? verifiedStatus : unverifiedStatus,
    },
  }))
  vi.spyOn(api, 'post').mockImplementation(async () => {
    verified = true
    return {
      data: {
        success: true,
        data: {
          verified: true,
          verification_type: 'personal',
          name_masked: '张*',
          id_number_masked: '110***********002X',
          verified_at: 1_700_000_000,
        },
      },
    }
  })

  renderCard()
  await screen.findByText('Not verified')
  expect(screen.getByText('API calls')).toBeInTheDocument()
  expect(screen.getByText('API key creation')).toBeInTheDocument()

  await user.click(screen.getByRole('button', { name: 'Verify now' }))
  await screen.findByText('Choose a verification type')
  const stepper = screen.getByRole('list', { name: 'Verification steps' })
  expect(within(stepper).getByText('Verification type')).toBeInTheDocument()
  expect(
    within(stepper).getByText('Verification information')
  ).toBeInTheDocument()
  expect(within(stepper).getByText('Verification result')).toBeInTheDocument()
  expect(
    within(stepper).getByText('Verification type').closest('li')
  ).toHaveAttribute('aria-current', 'step')
  await user.click(
    screen.getByRole('button', { name: /Personal verification/ })
  )
  await waitFor(() =>
    expect(
      within(stepper).getByText('Verification information').closest('li')
    ).toHaveAttribute('aria-current', 'step')
  )
  await user.click(screen.getByRole('button', { name: 'Submit verification' }))
  expect(await screen.findByText('Enter your real name')).toBeInTheDocument()
  expect(api.post).not.toHaveBeenCalled()

  await user.type(screen.getByRole('textbox', { name: 'Real name' }), '张三')
  await user.type(
    screen.getByRole('textbox', { name: 'ID number' }),
    '11010519491231002X'
  )
  await user.click(screen.getByRole('button', { name: 'Submit verification' }))

  await waitFor(() =>
    expect(api.post).toHaveBeenCalledWith(
      '/api/user/identity-verification',
      {
        verification_type: 'personal',
        real_name: '张三',
        id_number: '11010519491231002X',
      },
      expect.anything()
    )
  )
  expect(
    await screen.findByText('Real-name verification succeeded')
  ).toBeInTheDocument()
  await screen.findByText('Verified')
  expect(screen.getAllByText('张*').length).toBeGreaterThan(0)
  // The status refetch after submission must not replace the success screen.
  expect(
    screen.getByText('Real-name verification succeeded')
  ).toBeInTheDocument()
})

test('the drawer offers enterprise verification with its own fields', async () => {
  const user = userEvent.setup()
  vi.spyOn(api, 'get').mockResolvedValue({
    data: { success: true, data: unverifiedStatus },
  })
  const post = vi.spyOn(api, 'post').mockResolvedValue({
    data: {
      success: true,
      data: {
        verified: true,
        verification_type: 'enterprise',
        enterprise_name_masked: '示例******',
        credit_code_masked: '9135**********0Y43',
        verified_at: 1_700_000_000,
      },
    },
  })

  renderCard()
  await screen.findByText('Not verified')
  await user.click(screen.getByRole('button', { name: 'Verify now' }))
  await screen.findByText('Choose a verification type')
  await user.click(
    screen.getByRole('button', { name: /Enterprise verification/ })
  )
  await user.type(
    screen.getByRole('textbox', { name: 'Enterprise name' }),
    '示例科技有限公司'
  )
  await user.type(
    screen.getByRole('textbox', { name: 'Unified social credit code' }),
    '91350100m000100y43'
  )
  await user.click(screen.getByRole('button', { name: 'Submit verification' }))

  await waitFor(() =>
    expect(post).toHaveBeenCalledWith(
      '/api/user/identity-verification',
      {
        verification_type: 'enterprise',
        enterprise_name: '示例科技有限公司',
        credit_code: '91350100M000100Y43',
      },
      expect.anything()
    )
  )
  expect(
    await screen.findByText('Real-name verification succeeded')
  ).toBeInTheDocument()
})

test('enterprise verification collects legal representative details when required', async () => {
  const user = userEvent.setup()
  vi.spyOn(api, 'get').mockResolvedValue({
    data: {
      success: true,
      data: {
        ...unverifiedStatus,
        enterprise_requires_legal_representative: true,
      },
    },
  })
  const post = vi.spyOn(api, 'post').mockResolvedValue({
    data: {
      success: true,
      data: {
        verified: true,
        verification_type: 'enterprise',
        enterprise_name_masked: '示例******',
        credit_code_masked: '9135**********0Y43',
        verified_at: 1_700_000_000,
      },
    },
  })

  renderCard()
  await screen.findByText('Not verified')
  await user.click(screen.getByRole('button', { name: 'Verify now' }))
  await screen.findByText('Choose a verification type')
  await user.click(
    screen.getByRole('button', { name: /Enterprise verification/ })
  )
  await screen.findByRole('textbox', { name: 'Legal representative name' })
  await user.click(screen.getByRole('button', { name: 'Submit verification' }))
  expect(
    await screen.findByText('Enter the legal representative name')
  ).toBeInTheDocument()
  expect(post).not.toHaveBeenCalled()

  await user.type(
    screen.getByRole('textbox', { name: 'Enterprise name' }),
    '示例科技有限公司'
  )
  await user.type(
    screen.getByRole('textbox', { name: 'Unified social credit code' }),
    validEnterpriseCreditCode
  )
  await user.type(
    screen.getByRole('textbox', { name: 'Legal representative name' }),
    validLegalRepresentativeName
  )
  await user.type(
    screen.getByRole('textbox', { name: 'Legal representative ID number' }),
    validLegalRepresentativeIdNumber
  )
  await user.click(screen.getByRole('button', { name: 'Submit verification' }))

  await waitFor(() =>
    expect(post).toHaveBeenCalledWith(
      '/api/user/identity-verification',
      {
        verification_type: 'enterprise',
        enterprise_name: '示例科技有限公司',
        credit_code: validEnterpriseCreditCode,
        legal_person_name: validLegalRepresentativeName,
        legal_person_id_number: validLegalRepresentativeIdNumber,
      },
      expect.anything()
    )
  )
})

test('a verified account cannot start another verification', async () => {
  vi.spyOn(api, 'get').mockResolvedValue({
    data: { success: true, data: verifiedStatus },
  })
  renderCard()
  await screen.findByText('Verified')
  expect(screen.getByText('Verification type')).toBeInTheDocument()
  expect(screen.getByText('Personal verification')).toBeInTheDocument()
  expect(
    screen.queryByRole('button', { name: 'Verify now' })
  ).not.toBeInTheDocument()
})

test('the card renders nothing when the feature is disabled', async () => {
  vi.spyOn(api, 'get').mockResolvedValue({
    data: {
      success: true,
      data: { ...unverifiedStatus, enabled: false },
    },
  })
  const view = renderCard()
  await waitFor(() => expect(view.container).toBeEmptyDOMElement())
})

test('voluntary verification is explained when no action is restricted', async () => {
  vi.spyOn(api, 'get').mockResolvedValue({
    data: {
      success: true,
      data: { ...unverifiedStatus, restricted_actions: [] },
    },
  })
  renderCard()
  await screen.findByText('Not verified')
  expect(
    screen.getByText(
      'Verification is optional on this site; completing it records your real-name status.'
    )
  ).toBeInTheDocument()
})

test('a locked account cannot open the verification drawer', async () => {
  const lockedUntil = Math.floor(Date.now() / 1000) + 600
  vi.spyOn(api, 'get').mockResolvedValue({
    data: {
      success: true,
      data: { ...unverifiedStatus, locked_until: lockedUntil },
    },
  })
  renderCard()
  await screen.findByText('Not verified')
  expect(screen.getByRole('button', { name: 'Verify now' })).toBeDisabled()
})
