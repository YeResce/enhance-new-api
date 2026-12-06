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
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { ColumnDef } from '@tanstack/react-table'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { ArcoCard } from '@/components/arco'
import { ConfirmDialog } from '@/components/confirm-dialog'
import { CopyButton } from '@/components/copy-button'
import { Dialog } from '@/components/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { formatTimestampToDate } from '@/lib/format'
import { handleServerError } from '@/lib/handle-server-error'
import { requireServerSuccess } from '@/lib/server-error-message'

import {
  applyTeamJoinLink,
  createTeamInvitation,
  listSelfTeamInvitations,
  listTeamInvitations,
  resendTeamInvitation,
  respondToTeamInvitation,
  revokeTeamInvitation,
} from '../api'
import { teamScope } from '../queries'
import type { TeamInvitation, TeamSelfData } from '../types'
import { TeamDataList } from './team-data-list'

function ShareInvitationDialog({
  token,
  onClose,
}: {
  token: string | null
  onClose: () => void
}) {
  const { t } = useTranslation()
  const link = token
    ? new URL(
        `/team/overview#invite=${encodeURIComponent(token)}`,
        window.location.origin
      ).href
    : ''
  return (
    <Dialog
      open={Boolean(token)}
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
      title={t('Team invitation link')}
      contentHeight='auto'
    >
      <div className='flex min-w-0 items-center gap-2'>
        <Input aria-label={t('Team invitation link')} readOnly value={link} />
        <CopyButton value={link} />
      </div>
    </Dialog>
  )
}

export function InviteTeamMember({
  self,
  onRefresh,
}: {
  self: TeamSelfData
  onRefresh: () => Promise<void>
}) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const [mode, setMode] = useState<TeamInvitation['mode']>('username')
  const [invitee, setInvitee] = useState('')
  const [token, setToken] = useState<string | null>(null)
  const options = [
    { value: 'username', label: t('Username') },
    { value: 'email', label: t('Email') },
    { value: 'link', label: t('Team invitation link') },
  ]
  const invite = useMutation({
    mutationFn: async () => {
      const response = requireServerSuccess(
        await createTeamInvitation({
          mode,
          invitee: mode === 'link' ? undefined : invitee.trim(),
        })
      )
      setToken(response.data?.token ?? null)
    },
    onSuccess: async () => {
      toast.success(
        mode === 'link' ? t('Invitation link created') : t('Invitation sent')
      )
      setOpen(false)
      setInvitee('')
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: teamScope(self) }),
        onRefresh(),
      ])
    },
    onError: (error) =>
      handleServerError(error, t('Failed to send invitation')),
  })

  return (
    <>
      <Button onClick={() => setOpen(true)}>{t('Invite Member')}</Button>
      <Dialog
        open={open}
        onOpenChange={(value) => {
          if (!invite.isPending) setOpen(value)
        }}
        title={t('Invite Member')}
        contentHeight='auto'
      >
        <form
          className='space-y-4'
          onSubmit={(event) => {
            event.preventDefault()
            if (!invite.isPending && (mode === 'link' || invitee.trim())) {
              invite.mutate()
            }
          }}
        >
          <div className='space-y-2'>
            <Label htmlFor='invitation-mode'>{t('Invitation method')}</Label>
            <Select
              items={options}
              value={mode}
              onValueChange={(value) => {
                if (value) {
                  setMode(value as TeamInvitation['mode'])
                  setInvitee('')
                }
              }}
              disabled={invite.isPending}
            >
              <SelectTrigger id='invitation-mode' className='w-full'>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {options.map(({ value, label }) => (
                  <SelectItem key={value} value={value}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {mode !== 'link' && (
            <div className='space-y-2'>
              <Label htmlFor='invitee'>
                {mode === 'email' ? t('Email') : t('Username')}
              </Label>
              <Input
                id='invitee'
                type={mode === 'email' ? 'email' : 'text'}
                value={invitee}
                onChange={(event) => setInvitee(event.target.value)}
                disabled={invite.isPending}
                required
              />
              <p className='text-muted-foreground text-xs'>
                {t(
                  'One seat is reserved for the invitation; it expires in 7 days'
                )}
              </p>
            </div>
          )}
          <Button
            type='submit'
            disabled={invite.isPending || (mode !== 'link' && !invitee.trim())}
          >
            {mode === 'link' ? t('Create Link') : t('Send Invitation')}
          </Button>
        </form>
      </Dialog>
      <ShareInvitationDialog token={token} onClose={() => setToken(null)} />
    </>
  )
}

export function TeamInvitations({
  self,
  onRefresh,
}: {
  self: TeamSelfData
  onRefresh: () => Promise<void>
}) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const [pagination, setPagination] = useState({ pageIndex: 0, pageSize: 10 })
  const [token, setToken] = useState<string | null>(null)
  const [revoke, setRevoke] = useState<number | null>(null)
  const invitations = useQuery({
    queryKey: [...teamScope(self), 'invitations', pagination],
    queryFn: async () =>
      requireServerSuccess(
        await listTeamInvitations(pagination.pageIndex + 1, pagination.pageSize)
      ).data,
    meta: { errorToast: false },
  })
  const change = useMutation({
    mutationFn: async ({
      id,
      action,
    }: {
      id: number
      action: 'revoke' | 'resend'
    }) => {
      if (action === 'revoke') {
        requireServerSuccess(await revokeTeamInvitation(id))
        setRevoke(null)
      } else {
        const response = requireServerSuccess(await resendTeamInvitation(id))
        setToken(response.data?.token ?? null)
      }
    },
    onSuccess: async (_result, { action }) => {
      toast.success(
        action === 'revoke' ? t('Invitation revoked') : t('Invitation resent')
      )
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: teamScope(self) }),
        onRefresh(),
      ])
    },
    onError: (error) =>
      handleServerError(error, t('Failed to update invitation')),
  })
  const columns: ColumnDef<TeamInvitation>[] = [
    {
      id: 'invitee',
      header: t('Invitation'),
      meta: { mobileTitle: true },
      cell: ({ row: { original } }) =>
        original.invitee_hint || t('Team invitation link'),
    },
    {
      id: 'status',
      header: t('Status'),
      cell: ({ row }) => t(row.original.status.toUpperCase()),
    },
    {
      id: 'expires',
      header: t('Expires at'),
      cell: ({ row }) => formatTimestampToDate(row.original.expires_at),
    },
    {
      id: 'actions',
      header: t('Actions'),
      cell: ({ row: { original } }) =>
        original.status === 'pending' && (
          <div className='flex flex-wrap justify-end gap-2'>
            {(original.mode !== 'link' || original.invitee_user_id === 0) &&
              original.expires_at > Date.now() / 1000 && (
                <Button
                  size='sm'
                  variant='outline'
                  disabled={change.isPending}
                  onClick={() =>
                    change.mutate({ id: original.id, action: 'resend' })
                  }
                >
                  {t('Resend')}
                </Button>
              )}
            <Button
              size='sm'
              variant='outline'
              disabled={change.isPending}
              onClick={() => setRevoke(original.id)}
            >
              {t('Revoke')}
            </Button>
          </div>
        ),
    },
  ]

  return (
    <ArcoCard>
      <h3 className='mb-3 font-medium'>{t('Invitations')}</h3>
      <TeamDataList
        rows={invitations.data?.items ?? []}
        columns={columns}
        isPending={invitations.isPending}
        isError={invitations.isError}
        retry={() => void invitations.refetch()}
        emptyTitle={t('No invitations')}
        pagination={{
          state: pagination,
          onChange: setPagination,
          total: invitations.data?.total ?? 0,
        }}
      />
      <ShareInvitationDialog token={token} onClose={() => setToken(null)} />
      <ConfirmDialog
        open={revoke !== null}
        onOpenChange={(open) => {
          if (!open && !change.isPending) setRevoke(null)
        }}
        title={t('Revoke invitation')}
        desc={t('The recipient will no longer be able to use this invitation.')}
        confirmText={t('Revoke')}
        destructive
        isLoading={change.isPending}
        handleConfirm={() => {
          if (revoke !== null && !change.isPending) {
            change.mutate({ id: revoke, action: 'revoke' })
          }
        }}
      />
    </ArcoCard>
  )
}

export function TeamInvitationInbox({
  userId,
  onRefresh,
}: {
  userId?: number
  onRefresh: () => Promise<void>
}) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const [link, setLink] = useState(
    () => new URLSearchParams(window.location.hash.slice(1)).get('invite') ?? ''
  )
  const inboxKey = ['team', 'invitation-inbox', userId]
  const inbox = useQuery({
    queryKey: inboxKey,
    queryFn: async () =>
      requireServerSuccess(await listSelfTeamInvitations()).data ?? [],
    meta: { errorToast: false },
  })
  const change = useMutation({
    mutationFn: async (
      action:
        | { id: number; kind: 'accept' | 'decline' }
        | { kind: 'apply'; token: string }
    ) => {
      requireServerSuccess(
        await (action.kind === 'apply'
          ? applyTeamJoinLink(action.token)
          : respondToTeamInvitation(action.id, action.kind))
      )
    },
    onSuccess: async (_result, { kind }) => {
      const messages = {
        accept: t('Invitation accepted'),
        decline: t('Invitation declined'),
        apply: t('Join request submitted'),
      }
      if (kind === 'apply') {
        setLink('')
        if (new URLSearchParams(window.location.hash.slice(1)).has('invite')) {
          window.history.replaceState(
            window.history.state,
            '',
            window.location.pathname + window.location.search
          )
        }
      }
      toast.success(messages[kind])
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: inboxKey }),
        onRefresh(),
      ])
    },
    onError: (error) =>
      handleServerError(error, t('Failed to process team invitation')),
  })
  const columns: ColumnDef<TeamInvitation>[] = [
    {
      id: 'team',
      header: t('Team'),
      meta: { mobileTitle: true },
      cell: ({ row }) => row.original.team_name || t('Team'),
    },
    {
      id: 'status',
      header: t('Status'),
      cell: ({ row }) =>
        row.original.mode === 'link' ? t('Pending approval') : t('PENDING'),
    },
    {
      id: 'actions',
      header: t('Actions'),
      cell: ({ row: { original } }) =>
        original.mode !== 'link' && (
          <div className='flex flex-wrap justify-end gap-2'>
            <Button
              size='sm'
              disabled={change.isPending}
              onClick={() => change.mutate({ id: original.id, kind: 'accept' })}
            >
              {t('Accept')}
            </Button>
            <Button
              size='sm'
              variant='outline'
              disabled={change.isPending}
              onClick={() =>
                change.mutate({ id: original.id, kind: 'decline' })
              }
            >
              {t('Decline')}
            </Button>
          </div>
        ),
    },
  ]
  return (
    <>
      <ArcoCard
        aria-labelledby='team-join-heading'
        title={
          <span id='team-join-heading'>
            {t('Join with an invitation link')}
          </span>
        }
        headerClassName='h-auto min-h-11 py-2 [&_h3]:whitespace-normal'
        bodyClassName='p-4 sm:p-5'
      >
        <form
          className='space-y-2'
          onSubmit={(event) => {
            event.preventDefault()
            const value = link.trim()
            const url = URL.canParse(value) ? new URL(value) : null
            const token = url
              ? new URLSearchParams(url.hash.slice(1)).get('invite')
              : value
            if (!token) {
              toast.error(t('Team invitation link is invalid'))
              return
            }
            if (!change.isPending) change.mutate({ kind: 'apply', token })
          }}
        >
          <Label htmlFor='team-join-link'>{t('Team invitation link')}</Label>
          <div className='flex flex-col gap-2 sm:flex-row'>
            <Input
              id='team-join-link'
              aria-describedby='team-join-hint'
              className='h-9 sm:flex-1'
              value={link}
              onChange={(event) => setLink(event.target.value)}
              disabled={change.isPending}
              required
            />
            <Button
              type='submit'
              size='lg'
              disabled={!link.trim() || change.isPending}
            >
              {t('Request to Join')}
            </Button>
          </div>
          <p id='team-join-hint' className='text-muted-foreground text-sm'>
            {t('A team administrator must approve your request.')}
          </p>
        </form>
      </ArcoCard>
      <ArcoCard
        aria-labelledby='team-inbox-heading'
        title={
          <span id='team-inbox-heading'>{t('Invitations and requests')}</span>
        }
        headerClassName='h-auto min-h-11 py-2 [&_h3]:whitespace-normal'
        bodyClassName='p-4 sm:p-5'
      >
        {inbox.isSuccess && !inbox.data.length ? (
          <p className='text-muted-foreground text-sm'>
            {t('No invitations or pending requests')}
          </p>
        ) : (
          <TeamDataList
            rows={inbox.data ?? []}
            columns={columns}
            isPending={inbox.isPending}
            isError={inbox.isError}
            retry={() => void inbox.refetch()}
          />
        )}
      </ArcoCard>
    </>
  )
}
