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
import { Ellipsis } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { ArcoCard, ArcoTag, type ArcoTagTone } from '@/components/arco'
import { ConfirmDialog } from '@/components/confirm-dialog'
import { Dialog } from '@/components/dialog'
import { ErrorState } from '@/components/error-state'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { toIntlLocale } from '@/i18n/languages'
import { formatNumber } from '@/lib/format'
import { handleServerError } from '@/lib/handle-server-error'
import { requireServerSuccess } from '@/lib/server-error-message'

import {
  activateTeamMember,
  adjustSeatAllocation,
  updateTeamMember,
  removeTeamMember,
} from '../api'
import { teamMembersQuery, teamScope, teamSeatsQuery } from '../queries'
import type { TeamSelfData, TeamSelfMember } from '../types'
import { TeamDataList } from './team-data-list'
import { InviteTeamMember } from './team-invitations'
import { TeamPage } from './team-page'

const capabilityLabels = {
  manage_members: 'Manage members',
  manage_billing: 'Manage billing',
  manage_keys: 'Manage keys',
  view_usage: 'View usage',
  manage_models: 'Manage models',
} as const

const memberStatusTone: Record<string, ArcoTagTone> = {
  active: 'success',
  pending_activation: 'warning',
  suspended: 'danger',
}

export function TeamMembers(props: {
  self: TeamSelfData
  onRefresh: () => Promise<void>
}) {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const queryClient = useQueryClient()
  const members = useQuery(teamMembersQuery(props.self))
  const ownSeat = props.self.seat
  const viewer = props.self.member
  const isOwner = viewer?.role === 'owner'
  const isManager =
    isOwner || viewer?.capabilities?.includes('manage_members') === true
  const canManageModels =
    isOwner || viewer?.capabilities?.includes('manage_models') === true
  const canManageBilling =
    isOwner || viewer?.capabilities?.includes('manage_billing') === true
  const seats = useQuery({
    ...teamSeatsQuery(props.self),
    enabled:
      isManager ||
      canManageBilling ||
      members.data?.some(
        (member) => member.seat_id > 0 && member.seat_id !== ownSeat?.id
      ) === true,
  })
  const seatIndexById = new Map(
    seats.data?.map((seat) => [seat.id, seat.seat_index])
  )
  if (ownSeat) {
    seatIndexById.set(ownSeat.id, ownSeat.seat_index)
  }
  const [removeTarget, setRemoveTarget] = useState<TeamSelfMember | null>(null)
  const [editor, setEditor] = useState<{
    member: TeamSelfMember
    action: 'edit' | 'activate' | 'allocate'
  } | null>(null)
  const [role, setRole] = useState<string | null>(null)
  const [capabilities, setCapabilities] = useState<string[]>([])
  const [models, setModels] = useState('')
  const [baseLimit, setBaseLimit] = useState('')
  const [seatId, setSeatId] = useState<string | null>(null)
  const [quota, setQuota] = useState('')
  const availableSeats = (seats.data ?? []).filter(
    (seat) => seat.status === 'available'
  )
  const seatOptions = [
    { value: 'auto', label: t('Automatic') },
    ...availableSeats.map((seat) => ({
      value: String(seat.id),
      label: `#${formatNumber(seat.seat_index, locale)}`,
    })),
  ]
  const roleOptions = [
    { value: 'member', label: t('MEMBER') },
    { value: 'admin', label: t('ADMIN') },
  ]
  const editorTitles = {
    activate: t('Assign seat'),
    allocate: t('Adjust seat allocation'),
    edit: t('Edit member'),
  }

  const changeMember = useMutation({
    mutationFn: async ({
      member,
      action,
    }: {
      member: TeamSelfMember
      action: 'remove' | 'activate' | 'allocate' | 'edit'
    }) => {
      switch (action) {
        case 'remove':
          requireServerSuccess(await removeTeamMember(member.id))
          break
        case 'activate':
          requireServerSuccess(
            await activateTeamMember(
              member.id,
              seatId && seatId !== 'auto' ? Number(seatId) : undefined
            )
          )
          break
        case 'allocate':
          requireServerSuccess(
            await adjustSeatAllocation(member.seat_id, Number(quota))
          )
          break
        case 'edit': {
          const changes: Parameters<typeof updateTeamMember>[1] = {}
          if (isOwner && role && role !== member.role) changes.role = role
          if (
            isManager &&
            (capabilities.length !== member.capabilities.length ||
              capabilities.some(
                (capability, index) => capability !== member.capabilities[index]
              ))
          ) {
            changes.capabilities = capabilities
          }
          if (canManageModels && models !== member.model_limits) {
            changes.model_limits = models
              .split(',')
              .map((model) => model.trim())
              .filter(Boolean)
          }
          if (
            canManageBilling &&
            baseLimit !== String(member.base_limit ?? 0)
          ) {
            changes.base_limit = Number(baseLimit)
          }
          if (Object.keys(changes).length > 0) {
            requireServerSuccess(await updateTeamMember(member.id, changes))
          }
          break
        }
      }
    },
    onSuccess: async (_result, { action }) => {
      const messages = {
        activate: t('Member activated'),
        allocate: t('Seat allocation updated'),
        edit: t('Member updated'),
        remove: t('Member removed'),
      }
      toast.success(messages[action])
      setRemoveTarget(null)
      setEditor(null)
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: teamScope(props.self) }),
        props.onRefresh(),
      ])
    },
    onError: (error, { action }) => {
      const messages = {
        activate: t('Failed to activate member'),
        allocate: t('Failed to update seat allocation'),
        edit: t('Failed to update member'),
        remove: t('Failed to remove member'),
      }
      handleServerError(error, messages[action])
    },
  })

  const openEditor = (
    member: TeamSelfMember,
    action: 'edit' | 'activate' | 'allocate'
  ) => {
    setRole(member.role)
    setCapabilities(member.capabilities ?? [])
    setModels(member.model_limits)
    setBaseLimit(String(member.base_limit ?? 0))
    setSeatId('auto')
    setQuota(
      String(
        seats.data?.find((seat) => seat.id === member.seat_id)
          ?.allocated_quota ?? ''
      )
    )
    setEditor({ member, action })
  }

  const columns: ColumnDef<TeamSelfMember>[] = [
    {
      id: 'name',
      header: t('Member'),
      meta: { mobileTitle: true },
      cell: ({ row: { original: member } }) => (
        <span className='font-medium [overflow-wrap:anywhere]'>
          {member.display_name || member.username}
        </span>
      ),
    },
    {
      id: 'role',
      header: t('Role'),
      cell: ({ row }) => t(row.original.role.toUpperCase()),
    },
    {
      id: 'status',
      header: t('Status'),
      meta: { mobileBadge: true },
      cell: ({ row: { original: member } }) => (
        <ArcoTag dot tone={memberStatusTone[member.status] ?? 'neutral'}>
          {t(member.status.toUpperCase().replaceAll('_', ' '))}
        </ArcoTag>
      ),
    },
    {
      id: 'seat',
      header: t('Seat'),
      cell: ({ row: { original: member } }) => {
        if (member.seat_id <= 0) return t('No seat assigned')
        const seatIndex = seatIndexById.get(member.seat_id)
        return seatIndex === undefined
          ? '—'
          : `#${formatNumber(seatIndex, locale)}`
      },
    },
  ]
  if (isManager || canManageModels || canManageBilling) {
    columns.push({
      id: 'actions',
      header: t('Actions'),
      cell: ({ row: { original: member } }) => {
        const canEdit =
          member.role !== 'owner' &&
          (isManager || canManageModels || canManageBilling)
        const canRemove =
          isManager && member.role !== 'owner' && member.id !== viewer?.id
        const canActivate = isManager && member.status === 'pending_activation'
        const canAllocate = canManageBilling && member.seat_status === 'active'
        if (!canEdit && !canRemove && !canActivate && !canAllocate) return null
        return (
          <div className='flex flex-wrap items-center justify-end gap-2'>
            {canActivate && (
              <Button
                size='sm'
                variant='outline'
                disabled={changeMember.isPending}
                onClick={() => openEditor(member, 'activate')}
              >
                {t('Activate')}
              </Button>
            )}
            {(canEdit || canRemove || canAllocate) && (
              <DropdownMenu>
                <DropdownMenuTrigger
                  aria-label={t('More actions')}
                  render={
                    <Button
                      size='icon-sm'
                      variant='ghost'
                      disabled={changeMember.isPending}
                    />
                  }
                >
                  <Ellipsis aria-hidden='true' />
                </DropdownMenuTrigger>
                <DropdownMenuContent align='end' className='w-auto'>
                  {canEdit && (
                    <DropdownMenuItem
                      onClick={() => openEditor(member, 'edit')}
                    >
                      {t('Edit member')}
                    </DropdownMenuItem>
                  )}
                  {canAllocate && (
                    <DropdownMenuItem
                      onClick={() => openEditor(member, 'allocate')}
                    >
                      {t('Adjust seat allocation')}
                    </DropdownMenuItem>
                  )}
                  {canRemove && (
                    <DropdownMenuItem
                      variant='destructive'
                      onClick={() => setRemoveTarget(member)}
                    >
                      {t('Remove')}
                    </DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        )
      },
    })
  }

  return (
    <TeamPage
      title={t('Members & Seats')}
      action={
        isManager && (
          <InviteTeamMember self={props.self} onRefresh={props.onRefresh} />
        )
      }
    >
      <ArcoCard>
        {seats.isError && !members.isError && (
          <ErrorState
            className='min-h-0'
            onRetry={() => void seats.refetch()}
          />
        )}
        <TeamDataList
          rows={members.data ?? []}
          columns={columns}
          isPending={members.isPending}
          isError={members.isError}
          retry={() => void members.refetch()}
        />
      </ArcoCard>
      <Dialog
        open={editor !== null}
        onOpenChange={(open) => {
          if (!open && !changeMember.isPending) setEditor(null)
        }}
        title={editor ? editorTitles[editor.action] : ''}
        contentHeight='auto'
      >
        {editor && (
          <form
            className='space-y-4'
            onSubmit={(event) => {
              event.preventDefault()
              if (!changeMember.isPending) changeMember.mutate(editor)
            }}
          >
            {editor.action === 'edit' && (
              <>
                {isOwner && (
                  <div className='space-y-2'>
                    <Label htmlFor='member-role'>{t('Role')}</Label>
                    <Select
                      items={roleOptions}
                      value={role}
                      onValueChange={setRole}
                      disabled={changeMember.isPending}
                    >
                      <SelectTrigger id='member-role' className='w-full'>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {roleOptions.map(({ value, label }) => (
                          <SelectItem key={value} value={value}>
                            {label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}
                {isManager && (
                  <fieldset
                    className='space-y-2'
                    disabled={changeMember.isPending}
                  >
                    <legend className='mb-2 text-sm font-medium'>
                      {t('Capabilities')}
                    </legend>
                    {Object.entries(capabilityLabels).map(
                      ([capability, label]) => (
                        <Label key={capability}>
                          <Checkbox
                            checked={capabilities.includes(capability)}
                            disabled={
                              !isOwner &&
                              !viewer?.capabilities?.includes(capability) &&
                              !editor.member.capabilities.includes(capability)
                            }
                            onCheckedChange={(checked) =>
                              setCapabilities((current) =>
                                checked
                                  ? [...current, capability]
                                  : current.filter(
                                      (item) => item !== capability
                                    )
                              )
                            }
                          />
                          {t(label)}
                        </Label>
                      )
                    )}
                  </fieldset>
                )}
                {canManageModels && (
                  <div className='space-y-2'>
                    <Label htmlFor='member-models'>{t('Model Limits')}</Label>
                    <Input
                      id='member-models'
                      value={models}
                      onChange={(event) => setModels(event.target.value)}
                      disabled={changeMember.isPending}
                    />
                    <p className='text-muted-foreground text-xs'>
                      {t(
                        'Separate model names with commas. Leave empty to inherit the plan limits.'
                      )}
                    </p>
                  </div>
                )}
                {canManageBilling && (
                  <div className='space-y-2'>
                    <Label htmlFor='member-base-limit'>{t('Base limit')}</Label>
                    <Input
                      id='member-base-limit'
                      type='number'
                      min={0}
                      max={Number.MAX_SAFE_INTEGER}
                      step={1}
                      required
                      value={baseLimit}
                      onChange={(event) => setBaseLimit(event.target.value)}
                      disabled={changeMember.isPending}
                    />
                  </div>
                )}
              </>
            )}
            {editor.action === 'activate' && (
              <div className='space-y-2'>
                <Label htmlFor='member-seat'>{t('Seat')}</Label>
                <Select
                  items={seatOptions}
                  value={seatId}
                  onValueChange={setSeatId}
                  disabled={changeMember.isPending}
                >
                  <SelectTrigger id='member-seat' className='w-full'>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {seatOptions.map(({ value, label }) => (
                      <SelectItem key={value} value={value}>
                        {label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            {editor.action === 'allocate' && (
              <div className='space-y-2'>
                <Label htmlFor='seat-allocation'>
                  {t('Seat allocation (quota units)')}
                </Label>
                <Input
                  id='seat-allocation'
                  type='number'
                  min={0}
                  max={Number.MAX_SAFE_INTEGER}
                  step={1}
                  required
                  value={quota}
                  onChange={(event) => setQuota(event.target.value)}
                  disabled={changeMember.isPending}
                />
              </div>
            )}
            <Button type='submit' disabled={changeMember.isPending}>
              {editor.action === 'activate' ? t('Assign seat') : t('Save')}
            </Button>
          </form>
        )}
      </Dialog>
      <ConfirmDialog
        open={Boolean(removeTarget)}
        onOpenChange={(open) => {
          if (!open && !changeMember.isPending) setRemoveTarget(null)
        }}
        title={t('Remove member')}
        desc={t(
          'The seat follows the release rules: light usage releases it, heavy usage locks it until the cycle ends'
        )}
        confirmText={t('Remove')}
        destructive
        isLoading={changeMember.isPending}
        handleConfirm={() => {
          if (removeTarget && !changeMember.isPending) {
            changeMember.mutate({ member: removeTarget, action: 'remove' })
          }
        }}
      />
    </TeamPage>
  )
}
