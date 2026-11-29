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
import { IdCard } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { useIdentityVerificationGate } from '@/stores/identity-verification-store'

import { useIdentityVerification } from '../hooks/use-identity-verification'

const GATED_ACTIONS = new Set(['api_call', 'token_create'])

// IdentityVerificationNotice tells a user on the API keys page why keys and
// gateway calls are blocked until real-name verification completes.
export function IdentityVerificationNotice() {
  const { t } = useTranslation()
  const { status } = useIdentityVerification()
  const openSheet = useIdentityVerificationGate((state) => state.openSheet)

  if (
    !status?.enabled ||
    status.verified ||
    !(status.restricted_actions ?? []).some((action) => GATED_ACTIONS.has(action))
  ) {
    return null
  }

  return (
    <Alert className='mb-4'>
      <AlertDescription className='flex flex-wrap items-center justify-between gap-2'>
        <span className='flex items-center gap-2'>
          <IdCard className='size-4 shrink-0' aria-hidden='true' />
          {t(
            'Complete real-name verification to unlock API access and API key creation.'
          )}
        </span>
        <Button type='button' variant='outline' size='sm' onClick={openSheet}>
          {t('Verify now')}
        </Button>
      </AlertDescription>
    </Alert>
  )
}
