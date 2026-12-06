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
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import {
  Building2,
  LockKeyhole,
  LogOut,
  Mail,
  ShieldBan,
  ShieldCheck,
} from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { ErrorState } from '@/components/error-state'
import { SignOutDialog } from '@/components/sign-out-dialog'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
} from '@/components/ui/card'
import { IconBadge } from '@/components/ui/icon-badge'
import { getCurrentUserNotifications } from '@/features/notifications/api'
import { api, clearAuthenticatedClientState } from '@/lib/api'
import {
  createServerError,
  requireServerSuccess,
} from '@/lib/server-error-message'
import { useAuthStore } from '@/stores/auth-store'
import { useIdentityVerificationGate } from '@/stores/identity-verification-store'
import { useSystemConfigStore } from '@/stores/system-config-store'

import { IdentityVerificationGate } from './identity-verification-gate'

const restrictionPath = '/api/user/self/account-restrictions'

type Restriction = {
  type: 'identity' | 'ban'
  request_id: number
  reason?: string
}

type RestrictionResponse = {
  success?: boolean
  message?: string
  data?: Restriction[]
}

export function AccountRestrictionBoundary({
  children,
}: {
  children: ReactNode
}) {
  const { t } = useTranslation()
  const sessionId = useAuthStore((s) => s.auth.session?.sid)
  const restrictions = useQuery({
    queryKey: ['account-restrictions', sessionId],
    staleTime: 0,
    gcTime: 0,
    queryFn: async () => {
      const response = await api.get<RestrictionResponse>(restrictionPath)
      const result = requireServerSuccess(response.data)
      if (!result.data) throw createServerError(result)
      return result.data
    },
  })

  if (restrictions.isError) {
    return (
      <ErrorState
        title={t('Unable to check account access')}
        onRetry={() => void restrictions.refetch()}
      />
    )
  }
  if (!restrictions.isFetchedAfterMount) {
    return (
      <p className='p-6' role='status'>
        {t('Loading...')}
      </p>
    )
  }
  if (!restrictions.data?.length) return children

  return (
    <RestrictedAccount
      identity={restrictions.data.find((item) => item.type === 'identity')}
      ban={restrictions.data.find((item) => item.type === 'ban')}
      refresh={async () => {
        await restrictions.refetch()
      }}
    />
  )
}

function RestrictedAccount({
  identity,
  ban,
  refresh,
}: {
  identity?: Restriction
  ban?: Restriction
  refresh: () => Promise<void>
}) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { systemName, logo } = useSystemConfigStore((state) => state.config)
  const user = useAuthStore((state) => state.auth.user)
  const [signOutOpen, setSignOutOpen] = useState(false)
  const requestId = identity?.request_id
  const notifications = useQuery({
    queryKey: ['account-restriction-notifications', requestId],
    enabled: !!requestId,
    queryFn: async () =>
      requireServerSuccess(await getCurrentUserNotifications()).data ?? [],
    select: (items) =>
      items.find((item) => item.kind === 'identity_requirement'),
  })
  useEffect(() => {
    if (!requestId) return
    const gate = useIdentityVerificationGate.getState()
    gate.requestVerification()
    return () => {
      gate.closePrompt()
      gate.setSheetOpen(false)
    }
  }, [requestId])

  return (
    <div className='bg-background min-h-svh'>
      <header className='bg-card border-b'>
        <div className='mx-auto flex min-h-16 w-full max-w-5xl items-center justify-between gap-4 px-4 sm:px-8'>
          <div className='flex min-w-0 items-center gap-2.5'>
            <img
              src={logo}
              alt=''
              className='size-8 shrink-0 rounded-lg object-cover'
            />
            <span className='truncate text-sm font-semibold'>{systemName}</span>
          </div>
          <Button variant='outline' onClick={() => setSignOutOpen(true)}>
            <LogOut aria-hidden='true' />
            {t('Sign out')}
          </Button>
        </div>
      </header>
      <main
        aria-labelledby='account-restriction-title'
        className='mx-auto grid w-full max-w-5xl gap-6 px-4 py-8 sm:px-8 sm:py-12'
      >
        <div className='bg-card flex items-start gap-4 rounded-xl border p-5 shadow-sm sm:gap-5 sm:p-7'>
          <IconBadge
            tone={ban ? 'destructive' : 'primary'}
            size='lg'
            className='size-11 sm:size-14 sm:[&>svg]:size-6'
          >
            {ban ? <ShieldBan /> : <LockKeyhole />}
          </IconBadge>
          <div className='min-w-0 space-y-2'>
            <h1
              id='account-restriction-title'
              className='text-2xl font-semibold tracking-tight sm:text-3xl'
            >
              {ban ? t('Account banned') : t('Your account is restricted')}
            </h1>
            {ban && (
              <dl className='text-muted-foreground grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2'>
                <div className='flex min-w-0 flex-wrap gap-x-2'>
                  <dt>{t('Username')}</dt>
                  <dd className='text-foreground min-w-0 font-medium wrap-anywhere'>
                    {user?.username ?? '—'}
                  </dd>
                </div>
                <div className='flex min-w-0 flex-wrap gap-x-2'>
                  <dt>{t('Ban ID')}</dt>
                  <dd className='text-foreground font-mono font-medium tabular-nums'>
                    {ban.request_id}
                  </dd>
                </div>
              </dl>
            )}
          </div>
        </div>

        {ban && (
          <div className='grid min-w-0 gap-4 md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]'>
            <Card
              role='region'
              aria-labelledby='ban-reason-title'
              className='min-w-0 gap-4 py-5 sm:py-6'
            >
              <CardHeader className='px-5 sm:px-6'>
                <h2 id='ban-reason-title' className='text-base font-semibold'>
                  {t('Ban reason')}
                </h2>
              </CardHeader>
              <CardContent className='px-5 sm:px-6'>
                <p className='bg-muted/50 rounded-md px-4 py-3 text-sm leading-6 wrap-anywhere whitespace-pre-wrap [unicode-bidi:plaintext]'>
                  {ban.reason}
                </p>
              </CardContent>
            </Card>
            <Card
              role='region'
              aria-labelledby='account-appeal-title'
              className='min-w-0 gap-4 py-5 sm:py-6'
            >
              <CardHeader className='px-5 sm:px-6'>
                <div className='flex items-center gap-2'>
                  <Mail
                    aria-hidden='true'
                    className='text-muted-foreground size-4 shrink-0'
                  />
                  <h2
                    id='account-appeal-title'
                    className='text-base font-semibold'
                  >
                    {t('Account ban appeal')}
                  </h2>
                </div>
                <CardDescription className='leading-6'>
                  {t('Email the appropriate support team to appeal this ban.')}
                </CardDescription>
              </CardHeader>
              <CardContent className='px-5 sm:px-6'>
                <ul className='grid gap-3'>
                  <li className='bg-muted/50 flex min-w-0 items-start gap-3 rounded-lg p-4'>
                    <Mail
                      aria-hidden='true'
                      className='text-muted-foreground mt-0.5 size-4 shrink-0'
                    />
                    <div className='min-w-0 space-y-1'>
                      <h3 className='text-sm font-medium'>
                        {t('User appeal')}
                      </h3>
                      <a
                        className='text-primary text-sm whitespace-nowrap underline-offset-4 hover:underline focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2'
                        href='mailto:support@magicpixel.top'
                      >
                        support@magicpixel.top
                      </a>
                    </div>
                  </li>
                  <li className='bg-muted/50 flex min-w-0 items-start gap-3 rounded-lg p-4'>
                    <Building2
                      aria-hidden='true'
                      className='text-muted-foreground mt-0.5 size-4 shrink-0'
                    />
                    <div className='min-w-0 space-y-1'>
                      <h3 className='text-sm font-medium'>
                        {t('Enterprise appeal')}
                      </h3>
                      <a
                        className='text-primary text-sm whitespace-nowrap underline-offset-4 hover:underline focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2'
                        href='mailto:enterprise-support@magicpixel.top'
                      >
                        enterprise-support@magicpixel.top
                      </a>
                    </div>
                  </li>
                </ul>
              </CardContent>
            </Card>
          </div>
        )}

        {identity && (
          <Alert role='status' className='px-5 py-4 sm:px-6'>
            <ShieldCheck aria-hidden='true' />
            <AlertTitle>
              {t(
                notifications.data?.title.en ??
                  'Real-name verification required'
              )}
            </AlertTitle>
            <AlertDescription>
              {!ban && (
                <p>
                  {t(
                    notifications.data?.content.en ??
                      'Complete personal real-name verification to restore account access.'
                  )}
                </p>
              )}
              <Button
                className='mt-2'
                onClick={() =>
                  useIdentityVerificationGate.getState().openSheet()
                }
              >
                {t('Verify now')}
              </Button>
            </AlertDescription>
          </Alert>
        )}
        {ban && (
          <nav
            aria-label={`${t('User Agreement')} ${t('and')} ${t('Privacy Policy')}`}
            className='text-muted-foreground flex flex-wrap justify-center gap-x-4 gap-y-2 text-sm'
          >
            <a
              className='hover:text-primary underline underline-offset-4'
              href='/user-agreement'
            >
              {t('User Agreement')}
            </a>
            <a
              className='hover:text-primary underline underline-offset-4'
              href='/privacy-policy'
            >
              {t('Privacy Policy')}
            </a>
          </nav>
        )}
      </main>
      {identity && (
        <IdentityVerificationGate
          required
          onVerified={(result) => {
            if (result.reauthentication_required) {
              clearAuthenticatedClientState(queryClient)
              toast.success(
                t('Verification completed. Sign in again to continue.')
              )
              void navigate({ to: '/sign-in', replace: true })
              return
            }
            void refresh()
          }}
        />
      )}
      <SignOutDialog open={signOutOpen} onOpenChange={setSignOutOpen} />
    </div>
  )
}
