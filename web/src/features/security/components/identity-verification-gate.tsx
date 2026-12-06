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
import { useTranslation } from 'react-i18next'

import { ConfirmDialog } from '@/components/confirm-dialog'
import { useIdentityVerificationGate } from '@/stores/identity-verification-store'

import type { IdentityVerificationResult } from '../api'
import { IdentityVerificationSheet } from './identity-verification-sheet'

// IdentityVerificationGate mounts the global "verification required" prompt
// and the verification drawer for every authenticated page.
export function IdentityVerificationGate(
  props: {
    required?: boolean
    onVerified?: (result: IdentityVerificationResult) => void
  } = {}
) {
  const { t } = useTranslation()
  const promptOpen = useIdentityVerificationGate((state) => state.promptOpen)
  const closePrompt = useIdentityVerificationGate((state) => state.closePrompt)
  const openSheet = useIdentityVerificationGate((state) => state.openSheet)

  return (
    <>
      <ConfirmDialog
        open={promptOpen}
        onOpenChange={(open) => {
          if (!open) closePrompt()
        }}
        title={t('Real-name verification required')}
        desc={t(
          props.required
            ? 'Complete personal real-name verification to restore account access.'
            : 'This action requires real-name verification. Do you want to verify now?'
        )}
        cancelBtnText={t('Cancel')}
        confirmText={t('Verify now')}
        handleConfirm={openSheet}
      />
      <IdentityVerificationSheet
        required={props.required}
        onVerified={props.onVerified}
      />
    </>
  )
}
