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
import { BadgeCheck, Building2, IdCard, UserRound } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { StatusBadge } from '@/components/status-badge'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { IconBadge } from '@/components/ui/icon-badge'
import { Skeleton } from '@/components/ui/skeleton'
import { toIntlLocale } from '@/i18n/languages'
import { formatTimestampRelative } from '@/lib/format'
import { useIdentityVerificationGate } from '@/stores/identity-verification-store'

import { useIdentityVerification } from '../hooks/use-identity-verification'

const ACTION_LABEL_KEYS: Record<string, string> = {
  register: 'Registration',
  api_call: 'API calls',
  token_create: 'API key creation',
  topup: 'Top-up and payment',
  checkin: 'Daily check-in',
  aff_transfer: 'Invitation quota transfer',
}

export function IdentityVerificationCard() {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const { status, loading, error, refetch } = useIdentityVerification()
  const openSheet = useIdentityVerificationGate((state) => state.openSheet)

  if (loading) {
    return (
      <Card data-card-hover='false' className='gap-0 overflow-hidden py-0'>
        <CardHeader className='p-3 sm:p-5'>
          <Skeleton className='h-6 w-48' />
          <Skeleton className='mt-2 h-4 w-64' />
        </CardHeader>
        <CardContent className='p-3 sm:p-5'>
          <Skeleton className='h-16 w-full' />
        </CardContent>
      </Card>
    )
  }

  if (error) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>{t('Real-name verification')}</CardTitle>
        </CardHeader>
        <CardContent className='space-y-3'>
          <p role='alert'>{t('Failed to load the verification status')}</p>
          <Button variant='outline' onClick={() => void refetch()}>
            {t('Retry')}
          </Button>
        </CardContent>
      </Card>
    )
  }

  if (!status?.enabled) {
    return null
  }

  const restrictedActions = status.restricted_actions ?? []
  const lockedUntil = status.locked_until ?? 0
  const isLocked = lockedUntil * 1000 > Date.now()
  const isEnterprise = status.verification_type === 'enterprise'
  const availableTypes = status.types ?? []

  return (
    <Card data-card-hover='false' className='gap-0 overflow-hidden py-0'>
      <CardHeader className='p-3 sm:p-5'>
        <div className='flex items-start justify-between gap-3'>
          <div className='flex min-w-0 items-start gap-3'>
            <IconBadge tone={status.verified ? 'success' : 'warning'} size='sm'>
              {isEnterprise ? <Building2 /> : <IdCard />}
            </IconBadge>
            <div className='min-w-0'>
              <CardTitle className='text-lg tracking-tight sm:text-xl'>
                {t('Real-name verification')}
              </CardTitle>
              <CardDescription className='text-xs sm:text-sm'>
                {t('Verify your real name and ID number')}
              </CardDescription>
            </div>
          </div>
          <StatusBadge
            variant={status.verified ? 'success' : 'warning'}
            label={status.verified ? t('Verified') : t('Not verified')}
            icon={status.verified ? BadgeCheck : undefined}
            copyable={false}
          />
        </div>
      </CardHeader>
      <CardContent className='space-y-4 p-3 sm:p-5'>
        {status.verified ? (
          <dl className='grid gap-2 text-sm sm:grid-cols-2'>
            <div className='space-y-0.5 sm:col-span-2'>
              <dt className='text-muted-foreground text-xs'>
                {t('Verification type')}
              </dt>
              <dd className='font-medium'>
                {isEnterprise
                  ? t('Enterprise verification')
                  : t('Personal verification')}
              </dd>
            </div>
            <div className='space-y-0.5'>
              <dt className='text-muted-foreground text-xs'>
                {isEnterprise ? t('Enterprise name') : t('Real name')}
              </dt>
              <dd className='font-medium'>
                {isEnterprise
                  ? status.enterprise_name_masked
                  : status.name_masked}
              </dd>
            </div>
            <div className='space-y-0.5'>
              <dt className='text-muted-foreground text-xs'>
                {isEnterprise
                  ? t('Unified social credit code')
                  : t('ID number')}
              </dt>
              <dd className='font-medium'>
                {isEnterprise
                  ? status.credit_code_masked
                  : status.id_number_masked}
              </dd>
            </div>
            {status.verified_at ? (
              <div className='space-y-0.5 sm:col-span-2'>
                <dt className='text-muted-foreground text-xs'>
                  {t('Verified at')}
                </dt>
                <dd className='font-medium'>
                  {formatTimestampRelative(
                    status.verified_at,
                    'seconds',
                    locale
                  )}
                </dd>
              </div>
            ) : null}
          </dl>
        ) : (
          <div className='space-y-3'>
            {restrictedActions.length > 0 ? (
              <div className='space-y-1.5'>
                <p className='text-sm font-medium'>
                  {t('Restricted until you complete verification')}
                </p>
                <ul className='text-muted-foreground list-disc space-y-0.5 pl-5 text-sm'>
                  {restrictedActions.map((action) => (
                    <li key={action}>
                      {t(ACTION_LABEL_KEYS[action] ?? action)}
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className='text-muted-foreground text-sm'>
                {t(
                  'Verification is optional on this site; completing it records your real-name status.'
                )}
              </p>
            )}
            {isLocked ? (
              <Alert variant='destructive'>
                <AlertDescription>
                  {t('Too many failed attempts. Try again after {{time}}.', {
                    time: formatTimestampRelative(
                      lockedUntil,
                      'seconds',
                      locale
                    ),
                  })}
                </AlertDescription>
              </Alert>
            ) : null}
            <Button
              type='button'
              onClick={openSheet}
              disabled={isLocked || availableTypes.length === 0}
            >
              <UserRound className='size-4' />
              {t('Verify now')}
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
