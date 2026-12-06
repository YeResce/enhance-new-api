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
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { ArcoCard } from '@/components/arco'
import { ConfirmDialog } from '@/components/confirm-dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { handleServerError } from '@/lib/handle-server-error'
import { requireServerSuccess } from '@/lib/server-error-message'

import { dissolveTeam, leaveTeam, renameTeam } from '../api'
import { teamScope } from '../queries'
import type { TeamSelfData } from '../types'

export function TeamSettings(props: {
  self: TeamSelfData
  onRefresh: () => Promise<void>
}) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const teamName = props.self.team?.name ?? ''
  const [draftName, setDraftName] = useState<string | null>(null)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const isOwner = props.self.member?.role === 'owner'
  const canRename = isOwner || props.self.member?.role === 'admin'
  const name = draftName ?? teamName

  const rename = useMutation({
    mutationFn: async (nextName: string) =>
      requireServerSuccess(await renameTeam(nextName)),
    onSuccess: async () => {
      toast.success(t('Updated successfully'))
      await props.onRefresh()
      setDraftName(null)
    },
    onError: (error) => handleServerError(error, t('Update failed')),
  })

  const removeMembership = useMutation({
    mutationFn: async () =>
      requireServerSuccess(await (isOwner ? dissolveTeam() : leaveTeam())),
    onSuccess: async () => {
      toast.success(isOwner ? t('Team dissolved') : t('You have left the team'))
      setConfirmOpen(false)
      await props.onRefresh()
      queryClient.removeQueries({ queryKey: teamScope(props.self) })
    },
    onError: (error) =>
      handleServerError(
        error,
        isOwner
          ? t('Failed to dissolve the team')
          : t('Failed to leave the team')
      ),
  })
  const confirmationTitle = isOwner
    ? t('Dissolve the team')
    : t('Leave the team')
  const actionText = isOwner ? t('Dissolve') : t('Leave')

  return (
    <>
      <ArcoCard title={t('Team Name')}>
        {canRename ? (
          <form
            className='flex flex-wrap items-end gap-2'
            onSubmit={(event) => {
              event.preventDefault()
              if (
                !rename.isPending &&
                name.trim() &&
                name.trim() !== teamName
              ) {
                rename.mutate(name.trim())
              }
            }}
          >
            <div className='w-full space-y-2 sm:max-w-sm'>
              <Label htmlFor='team-name-setting'>{t('Team Name')}</Label>
              <Input
                id='team-name-setting'
                value={name}
                maxLength={40}
                disabled={rename.isPending}
                onChange={(event) => setDraftName(event.target.value)}
              />
            </div>
            <Button
              type='submit'
              disabled={
                rename.isPending || !name.trim() || name.trim() === teamName
              }
            >
              {rename.isPending ? t('Processing') : t('Save')}
            </Button>
          </form>
        ) : (
          <p className='text-sm font-medium [overflow-wrap:anywhere]'>
            {teamName}
          </p>
        )}
      </ArcoCard>

      <ArcoCard title={t('Danger Zone')} className='border-destructive/30'>
        <div className='flex flex-wrap items-center justify-between gap-3'>
          <div>
            <h4 className='text-sm font-medium'>{confirmationTitle}</h4>
            <p className='text-muted-foreground text-sm'>
              {isOwner
                ? t(
                    'Removes every member and key; remaining add-on packs are voided'
                  )
                : t(
                    'Your membership is removed immediately and your team keys are disabled'
                  )}
            </p>
          </div>
          <Button variant='destructive' onClick={() => setConfirmOpen(true)}>
            {actionText}
          </Button>
        </div>
      </ArcoCard>

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={(open) => {
          if (!removeMembership.isPending) setConfirmOpen(open)
        }}
        title={confirmationTitle}
        desc={
          isOwner
            ? t(
                'This deletes memberships, disables team keys and voids remaining add-on packs. This cannot be undone.'
              )
            : t(
                'Your membership is removed immediately and your team keys are disabled'
              )
        }
        confirmText={actionText}
        destructive
        isLoading={removeMembership.isPending}
        handleConfirm={() => {
          if (!removeMembership.isPending) removeMembership.mutate()
        }}
      />
    </>
  )
}
