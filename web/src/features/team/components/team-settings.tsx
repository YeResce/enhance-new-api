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
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/confirm-dialog'
import { TitledCard } from '@/components/ui/titled-card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { handleServerError } from '@/lib/handle-server-error'
import { dissolveTeam, leaveTeam, renameTeam } from '../api'
import type { TeamSelfData } from '../types'

interface Props {
  self: TeamSelfData
  onRefresh: () => void | Promise<void>
}

// TeamSettings handles rename, member leave and owner dissolution (§10.2
// 设置). Dissolution requires no running subscription and voids add-on packs
// after confirmation.
export function TeamSettings(props: Props) {
  const { t } = useTranslation()
  const [name, setName] = useState(props.self.team?.name ?? '')
  const [saving, setSaving] = useState(false)
  const [leaveOpen, setLeaveOpen] = useState(false)
  const [dissolveOpen, setDissolveOpen] = useState(false)

  const isOwner = props.self.member?.role === 'owner'

  const handleRename = async () => {
    if (!name.trim()) return
    setSaving(true)
    try {
      const res = await renameTeam(name.trim())
      if (res.success) {
        toast.success(t('Updated successfully'))
        await props.onRefresh()
      } else {
        handleServerError(res, t('Update failed'))
      }
    } catch (error) {
      handleServerError(error, t('Update failed'))
    } finally {
      setSaving(false)
    }
  }

  const handleLeave = async () => {
    try {
      const res = await leaveTeam()
      if (res.success) {
        toast.success(t('You have left the team'))
        setLeaveOpen(false)
        await props.onRefresh()
      } else {
        handleServerError(res, t('Failed to leave the team'))
      }
    } catch (error) {
      handleServerError(error, t('Failed to leave the team'))
    }
  }

  const handleDissolve = async () => {
    try {
      const res = await dissolveTeam()
      if (res.success) {
        toast.success(t('Team dissolved'))
        setDissolveOpen(false)
        await props.onRefresh()
      } else {
        handleServerError(res, t('Failed to dissolve the team'))
      }
    } catch (error) {
      handleServerError(error, t('Failed to dissolve the team'))
    }
  }

  return (
    <div className='flex flex-col gap-4'>
      <TitledCard
        title={t('Team Name')}
        icon={<span />}
        disableHoverEffect
        contentClassName='space-y-3'
      >
        <div className='space-y-2'>
          <Label htmlFor='team-name-setting'>{t('Team Name')}</Label>
          <div className='flex gap-2'>
            <Input
              id='team-name-setting'
              value={name}
              maxLength={40}
              onChange={(e) => setName(e.target.value)}
            />
            <Button disabled={saving} onClick={() => void handleRename()}>
              {saving ? t('Processing') : t('Save')}
            </Button>
          </div>
        </div>
      </TitledCard>

      <TitledCard
        title={t('Danger Zone')}
        icon={<span />}
        disableHoverEffect
        contentClassName='space-y-3'
      >
        <div className='flex flex-wrap items-center justify-between gap-2'>
          <div>
            <div className='text-sm font-medium'>{t('Leave the team')}</div>
            <p className='text-muted-foreground text-xs'>
              {t('Your seat follows the release rules; the team owner cannot leave')}
            </p>
          </div>
          {!isOwner && (
            <Button variant='outline' onClick={() => setLeaveOpen(true)}>
              {t('Leave')}
            </Button>
          )}
        </div>
        {isOwner && (
          <div className='flex flex-wrap items-center justify-between gap-2'>
            <div>
              <div className='text-sm font-medium'>{t('Dissolve the team')}</div>
              <p className='text-muted-foreground text-xs'>
                {t(
                  'Removes every member and key; remaining add-on packs are voided'
                )}
              </p>
            </div>
            <Button variant='destructive' onClick={() => setDissolveOpen(true)}>
              {t('Dissolve')}
            </Button>
          </div>
        )}
      </TitledCard>

      <ConfirmDialog
        open={leaveOpen}
        onOpenChange={setLeaveOpen}
        title={t('Leave the team')}
        desc={t(
          'Your membership is removed immediately and your team keys are disabled'
        )}
        confirmText={t('Leave')}
        handleConfirm={() => void handleLeave()}
      />
      <ConfirmDialog
        open={dissolveOpen}
        onOpenChange={setDissolveOpen}
        title={t('Dissolve the team')}
        desc={t(
          'This deletes memberships, disables team keys and voids remaining add-on packs. This cannot be undone.'
        )}
        confirmText={t('Dissolve')}
        handleConfirm={() => void handleDissolve()}
      />
    </div>
  )
}
