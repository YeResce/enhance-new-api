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
import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/confirm-dialog'
import { Dialog } from '@/components/dialog'
import { StatusBadge } from '@/components/status-badge'
import { Button } from '@/components/ui/button'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { TitledCard } from '@/components/ui/titled-card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { handleServerError } from '@/lib/handle-server-error'
import { formatQuota } from '@/lib/format'

import {
  listTeamMembers,
  removeTeamMember,
  activateTeamMember,
  createTeamInvitation,
} from '../api'
import type { TeamSelfData, TeamSelfMember } from '../types'

interface Props {
  self: TeamSelfData
  onRefresh: () => void | Promise<void>
}

const memberStatusVariant: Record<string, 'success' | 'warning' | 'neutral'> = {
  active: 'success',
  pending_activation: 'warning',
  suspended: 'neutral',
}

// TeamMembers renders the member table with invite / activate / remove
// actions, gated by the caller's capabilities (§10.2 成员).
export function TeamMembers(props: Props) {
  const { t } = useTranslation()
  const [members, setMembers] = useState<TeamSelfMember[]>([])
  const [loading, setLoading] = useState(true)
  const [inviteOpen, setInviteOpen] = useState(false)
  const [invitee, setInvitee] = useState('')
  const [inviting, setInviting] = useState(false)
  const [removeTarget, setRemoveTarget] = useState<TeamSelfMember | null>(null)

  const isManager =
    props.self.member?.role === 'owner' ||
    (props.self.member?.capabilities ?? []).includes('manage_members')

  const load = useCallback(async () => {
    try {
      const res = await listTeamMembers()
      if (res.success) setMembers(res.data || [])
    } catch (error) {
      handleServerError(error)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const handleInvite = async () => {
    if (!invitee.trim()) return
    setInviting(true)
    try {
      const res = await createTeamInvitation({
        mode: 'username',
        invitee: invitee.trim(),
      })
      if (res.success) {
        toast.success(t('Invitation sent'))
        setInviteOpen(false)
        setInvitee('')
        void props.onRefresh()
      } else {
        handleServerError(res, t('Failed to send invitation'))
      }
    } catch (error) {
      handleServerError(error, t('Failed to send invitation'))
    } finally {
      setInviting(false)
    }
  }

  const handleActivate = async (member: TeamSelfMember) => {
    try {
      const res = await activateTeamMember(member.id)
      if (res.success) {
        toast.success(t('Member activated'))
        await Promise.all([load(), props.onRefresh()])
      } else {
        handleServerError(res, t('Failed to activate member'))
      }
    } catch (error) {
      handleServerError(error, t('Failed to activate member'))
    }
  }

  const handleRemove = async () => {
    if (!removeTarget) return
    try {
      const res = await removeTeamMember(removeTarget.id)
      if (res.success) {
        toast.success(t('Member removed'))
        setRemoveTarget(null)
        await Promise.all([load(), props.onRefresh()])
      } else {
        handleServerError(res, t('Failed to remove member'))
      }
    } catch (error) {
      handleServerError(error, t('Failed to remove member'))
    }
  }

  return (
    <TitledCard
      title={t('Members')}
      description={t('Members occupy seats and consume team quota')}
      icon={<span />}
      disableHoverEffect
      contentClassName='space-y-4'
    >
      {isManager && (
        <div className='flex justify-end'>
          <Button size='sm' onClick={() => setInviteOpen(true)}>
            {t('Invite Member')}
          </Button>
        </div>
      )}

      {loading && <p className='text-muted-foreground py-6 text-center text-sm'>{t('Loading')}</p>}
      {!loading && (
      <div className='overflow-x-auto'>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('Member')}</TableHead>
              <TableHead>{t('Role')}</TableHead>
              <TableHead>{t('Status')}</TableHead>
              <TableHead>{t('Seat')}</TableHead>
              <TableHead>{t('Base used')}</TableHead>
              <TableHead className='text-right'>{t('Actions')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {members.map((m) => (
              <TableRow key={m.id}>
                <TableCell className='font-medium'>
                  {m.display_name || m.username}
                </TableCell>
                <TableCell>{t(m.role.toUpperCase())}</TableCell>
                <TableCell>
                  <StatusBadge
                    label={t(m.status.toUpperCase().replaceAll('_', ' '))}
                    variant={memberStatusVariant[m.status] ?? 'neutral'}
                    copyable={false}
                  />
                </TableCell>
                <TableCell>{m.seat_id > 0 ? `#${m.seat_id}` : '-'}</TableCell>
                <TableCell>{formatQuota(m.cycle_base_used)}</TableCell>
                <TableCell className='text-right'>
                  {isManager && m.role !== 'owner' && (
                    <div className='flex justify-end gap-2'>
                      {m.status === 'pending_activation' && (
                        <Button
                          size='sm'
                          variant='outline'
                          onClick={() => void handleActivate(m)}
                        >
                          {t('Activate')}
                        </Button>
                      )}
                      <Button
                        size='sm'
                        variant='destructive'
                        onClick={() => setRemoveTarget(m)}
                      >
                        {t('Remove')}
                      </Button>
                    </div>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      )}

      <Dialog
        open={inviteOpen}
        onOpenChange={setInviteOpen}
        title={t('Invite Member')}
        contentClassName='sm:max-w-sm'
        contentHeight='auto'
        bodyClassName='space-y-4'
      >
        <div className='space-y-2'>
          <Label htmlFor='invitee'>{t('Username')}</Label>
          <Input
            id='invitee'
            value={invitee}
            onChange={(e) => setInvitee(e.target.value)}
            placeholder={t('Exact username')}
          />
          <p className='text-muted-foreground text-xs'>
            {t('One seat is reserved for the invitation; it expires in 7 days')}
          </p>
        </div>
        <Button className='w-full' disabled={inviting} onClick={() => void handleInvite()}>
          {inviting ? t('Processing') : t('Send Invitation')}
        </Button>
      </Dialog>

      <ConfirmDialog
        open={!!removeTarget}
        onOpenChange={(open) => {
          if (!open) setRemoveTarget(null)
        }}
        title={t('Remove member')}
        desc={t(
          'The seat follows the release rules: light usage releases it, heavy usage locks it until the cycle ends'
        )}
        confirmText={t('Remove')}
        handleConfirm={() => void handleRemove()}
      />
    </TitledCard>
  )
}
