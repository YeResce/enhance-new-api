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
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/confirm-dialog'
import { Button } from '@/components/ui/button'
import { handleServerError } from '@/lib/handle-server-error'
import { createRandomId } from '@/lib/random-id'
import {
  createServerError,
  requireServerSuccess,
} from '@/lib/server-error-message'
import { useAuthStore } from '@/stores/auth-store'

import {
  previewPersonalIdentityRequirement,
  requirePersonalIdentity,
} from '../api'
import { USER_ROLE } from '../constants'
import { useUsers } from './users-provider'

export function UsersPrimaryButtons() {
  const { t } = useTranslation()
  const {
    setOpen,
    setCurrentRow,
    requestVerification,
    triggerRefresh,
    verificationActive,
  } = useUsers()
  const isRoot = useAuthStore(
    (state) => state.auth.user?.role === USER_ROLE.ROOT
  )
  const [pending, setPending] = useState(false)
  const [preview, setPreview] = useState<{
    affected: number
    reference: string
  } | null>(null)
  const title = t('Require verification sitewide')

  const handleCreate = () => {
    setCurrentRow(null)
    setOpen('create')
  }

  const loadPreview = async () => {
    setPending(true)
    try {
      const result = requireServerSuccess(
        await previewPersonalIdentityRequirement()
      )
      if (!result.data) throw createServerError(result)
      setPreview({
        affected: result.data.affected,
        reference: createRandomId(),
      })
    } catch (error) {
      handleServerError(error, t('Failed to update account restrictions'))
    } finally {
      setPending(false)
    }
  }

  const submit = async () => {
    if (!preview) return
    setPending(true)
    try {
      const proof = await requestVerification({
        scope: 'admin.user.restriction',
        context: {
          user_id: 0,
          action: 'require_identity',
          reference: preview.reference,
        },
        title,
      })
      if (!proof) return
      const result = requireServerSuccess(
        await requirePersonalIdentity(0, preview.reference, proof.proof_token)
      )
      if (!result.data) throw createServerError(result)
      toast.success(
        t('Verification request #{{id}} affected {{count}} accounts.', {
          id: result.data.id,
          count: result.data.affected,
        })
      )
      setPreview(null)
      triggerRefresh()
    } catch (error) {
      handleServerError(error, t('Failed to update account restrictions'))
    } finally {
      setPending(false)
    }
  }

  return (
    <div className='flex gap-2'>
      {isRoot && (
        <Button
          size='sm'
          variant='outline'
          disabled={pending}
          onClick={() => void loadPreview()}
        >
          {title}
        </Button>
      )}
      <Button size='sm' onClick={handleCreate}>
        <Plus className='h-4 w-4' />
        {t('Add User')}
      </Button>
      <ConfirmDialog
        open={!!preview && !verificationActive}
        onOpenChange={(open) => {
          if (!open) setPreview(null)
        }}
        title={title}
        desc={t(
          'Estimated accounts affected: {{count}}. The final count is calculated on submission.',
          { count: preview?.affected }
        )}
        confirmText={title}
        isLoading={pending}
        handleConfirm={() => void submit()}
      />
    </div>
  )
}
