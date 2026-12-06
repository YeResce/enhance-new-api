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
import { zodResolver } from '@hookform/resolvers/zod'
import { useQuery } from '@tanstack/react-query'
import type { ColumnDef } from '@tanstack/react-table'
import { useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { ArcoCard, ArcoTag } from '@/components/arco'
import { ConfirmDialog } from '@/components/confirm-dialog'
import { CopyButton } from '@/components/copy-button'
import { Dialog } from '@/components/dialog'
import { ErrorState } from '@/components/error-state'
import { Button } from '@/components/ui/button'
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { ApiKeyFormDrawer } from '@/features/keys/components/api-key-form-drawer'
import {
  type ApiKeyFormValues,
  getApiKeyBatchName,
  getApiKeyFormDefaultValues,
  getApiKeyFormSchema,
  transformFormDataToPayload,
} from '@/features/keys/lib'
import { toIntlLocale } from '@/i18n/languages'
import { formatNumber } from '@/lib/format'
import { handleServerError } from '@/lib/handle-server-error'
import { requireServerSuccess } from '@/lib/server-error-message'

import {
  createTeamToken,
  listTeamTokens,
  revealTeamToken,
  revokeTeamToken,
} from '../api'
import { teamMembersQuery, teamScope } from '../queries'
import type { TeamSelfData, TeamToken } from '../types'
import { TeamDataList } from './team-data-list'
import { TeamPage } from './team-page'

export function TeamKeys(props: { self: TeamSelfData }) {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const [createOpen, setCreateOpen] = useState(false)
  const planGroups = props.self.key_groups ?? []
  const groups = (planGroups.length ? [...planGroups, 'auto'] : []).map(
    (value) => ({ value, label: value })
  )
  const globalAutoGroupOptions = (props.self.key_auto_groups ?? []).map(
    (value) => ({ value, label: value })
  )
  const maxAutoGroups = props.self.max_key_auto_groups ?? 5
  const form = useForm<ApiKeyFormValues>({
    resolver: zodResolver(getApiKeyFormSchema(t, maxAutoGroups)),
  })
  const [ownerUserId, setOwnerUserId] = useState<string | null>(null)
  const [plaintext, setPlaintext] = useState<string[]>([])
  const [revokeTarget, setRevokeTarget] = useState<TeamToken | null>(null)
  const submitting = useRef(false)
  const [pending, setPending] = useState(false)
  const currentMember = props.self.member
  const isManager =
    currentMember?.role === 'owner' ||
    currentMember?.capabilities?.includes('manage_keys') === true

  const members = useQuery({
    ...teamMembersQuery(props.self),
    enabled: isManager,
  })
  const tokens = useQuery({
    queryKey: [...teamScope(props.self), 'keys'],
    queryFn: async () =>
      requireServerSuccess(await listTeamTokens()).data ?? null,
    meta: { errorToast: false },
  })
  const memberByUser = new Map(
    members.data?.map((member) => [member.user_id, member])
  )
  const activeOwners = (members.data ?? [])
    .filter((member) => member.status === 'active')
    .map((member) => ({
      value: String(member.user_id),
      label: member.display_name || member.username,
    }))
  const selectedOwner = activeOwners.find(
    (owner) => owner.value === ownerUserId
  )
  const ownerModels = (userId: string | null) => {
    const limits = memberByUser
      .get(Number(userId))
      ?.model_limits?.split(',')
      .map((limit) => limit.trim())
      .filter(Boolean)
    return (props.self.key_models ?? []).filter(
      (model) =>
        !limits?.length ||
        limits.some(
          (limit) =>
            limit === model ||
            (limit.length > 1 &&
              limit.endsWith('*') &&
              model.startsWith(limit.slice(0, -1)))
        )
    )
  }
  const models = ownerModels(ownerUserId)

  // Keep plaintext responses out of the query and mutation caches.
  const runKeyAction = async (
    operation: () => Promise<void>,
    errorMessage: string
  ) => {
    if (submitting.current) return
    submitting.current = true
    setPending(true)
    try {
      await operation()
    } catch (error) {
      handleServerError(error, errorMessage)
    } finally {
      submitting.current = false
      setPending(false)
    }
  }

  const create = async (values: ApiKeyFormValues) => {
    if (
      !isManager ||
      !selectedOwner ||
      members.isError ||
      !groups.some((group) => group.value === values.group)
    ) {
      return
    }

    const owner = Number(selectedOwner.value)
    const {
      allow_user_quota_query,
      model_limits_enabled,
      model_limits,
      ...payload
    } = transformFormDataToPayload(values)
    const createdKeys: string[] = []
    let createdCount = 0
    await runKeyAction(async () => {
      try {
        for (let i = 0; i < (values.tokenCount ?? 1); i++) {
          const response = requireServerSuccess(
            await createTeamToken({
              ...payload,
              name: getApiKeyBatchName(values.name.trim(), i),
              owner_user_id: owner,
              model_limits: model_limits_enabled ? model_limits.split(',') : [],
              allow_team_quota_query: allow_user_quota_query,
            })
          )
          createdCount++
          if (owner === currentMember?.user_id && response.data?.key) {
            createdKeys.push(response.data.key)
          }
        }
      } finally {
        if (createdCount > 0) {
          setCreateOpen(false)
          setPlaintext(createdKeys)
          toast.success(
            t('Successfully created {{count}} API Key(s)', {
              count: createdCount,
            })
          )
          await tokens.refetch()
        }
      }
    }, t('Failed to create team key'))
  }

  const columns: ColumnDef<TeamToken>[] = [
    {
      id: 'name',
      header: t('Name'),
      meta: { mobileTitle: true },
      cell: ({ row }) => (
        <span className='font-medium [overflow-wrap:anywhere]'>
          {row.original.name}
        </span>
      ),
    },
    {
      id: 'key',
      header: t('Key'),
      cell: ({ row }) => (
        <code className='text-muted-foreground text-xs [overflow-wrap:anywhere]'>
          {row.original.key}
        </code>
      ),
    },
    {
      id: 'status',
      header: t('Status'),
      meta: { mobileBadge: true },
      cell: ({ row }) => (
        <ArcoTag dot tone={row.original.status === 1 ? 'success' : 'neutral'}>
          {row.original.status === 1 ? t('ENABLED') : t('DISABLED')}
        </ArcoTag>
      ),
    },
    {
      id: 'owner',
      header: t('Owning member'),
      cell: ({ row }) => {
        const userId = row.original.user_id
        const owner =
          userId === currentMember?.user_id
            ? currentMember
            : memberByUser.get(userId)
        return (
          <span className='[overflow-wrap:anywhere]'>
            {owner?.display_name ||
              owner?.username ||
              `#${formatNumber(userId, locale)}`}
          </span>
        )
      },
    },
    {
      id: 'actions',
      header: t('Actions'),
      cell: ({ row: { original: token } }) => {
        const isOwner = token.user_id === currentMember?.user_id
        return (
          <div className='flex flex-wrap justify-end gap-2'>
            {isOwner && (
              <Button
                size='sm'
                variant='outline'
                disabled={pending}
                onClick={() => {
                  void runKeyAction(async () => {
                    const result = requireServerSuccess(
                      await revealTeamToken(token.id)
                    )
                    if (result.data?.key) setPlaintext([result.data.key])
                  }, t('Only the owning member can view the full key'))
                }}
              >
                {t('View Key')}
              </Button>
            )}
            {(isOwner || isManager) && token.status === 1 && (
              <Button
                size='sm'
                variant='destructive'
                disabled={pending}
                onClick={() => setRevokeTarget(token)}
              >
                {t('Revoke')}
              </Button>
            )}
          </div>
        )
      },
    },
  ]

  return (
    <TeamPage
      title={t('Team Keys')}
      action={
        isManager && (
          <Button
            className='max-w-full whitespace-normal'
            onClick={() => {
              setOwnerUserId(
                currentMember?.status === 'active'
                  ? String(currentMember.user_id)
                  : null
              )
              form.reset({
                ...getApiKeyFormDefaultValues(false),
                group: planGroups[0] ?? '',
                allow_user_quota_query: false,
              })
              setCreateOpen(true)
            }}
          >
            {t('Create Team Key')}
          </Button>
        )
      }
    >
      <ArcoCard>
        {isManager && members.isError && !createOpen && (
          <ErrorState
            className='min-h-0'
            onRetry={() => void members.refetch()}
          />
        )}
        <TeamDataList
          rows={tokens.data?.items ?? []}
          columns={columns}
          isPending={tokens.isPending}
          isError={tokens.isError}
          retry={() => void tokens.refetch()}
          emptyTitle={t('No team keys yet')}
        />
      </ArcoCard>
      {isManager && (
        <ApiKeyFormDrawer
          open={createOpen}
          onOpenChange={(open) => {
            if (!submitting.current) setCreateOpen(open)
          }}
          form={form}
          isFormInitialized
          isSubmitting={pending}
          onSubmit={create}
          groups={groups}
          models={models}
          globalAutoGroupOptions={globalAutoGroupOptions}
          maxAutoGroups={maxAutoGroups}
          team
          submitDisabled={
            members.isError || !selectedOwner || groups.length === 0
          }
          ownerField={
            <Field>
              <FieldLabel htmlFor='token-owner'>
                {t('Owning member')}
              </FieldLabel>
              <Select
                items={activeOwners}
                value={selectedOwner?.value ?? null}
                onValueChange={(userId) => {
                  const allowed = ownerModels(userId)
                  form.setValue(
                    'model_limits',
                    form
                      .getValues('model_limits')
                      .filter((model) => allowed.includes(model))
                  )
                  setOwnerUserId(userId)
                }}
                disabled={
                  pending || members.isError || activeOwners.length === 0
                }
              >
                <SelectTrigger id='token-owner' className='w-full'>
                  <SelectValue placeholder={t('Select an active member')} />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {activeOwners.map((owner) => (
                      <SelectItem key={owner.value} value={owner.value}>
                        {owner.label}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
              {members.isPending && (
                <FieldDescription>{t('Loading')}</FieldDescription>
              )}
              {members.isSuccess && activeOwners.length === 0 && (
                <FieldDescription>{t('No active members')}</FieldDescription>
              )}
              {members.isError && (
                <ErrorState
                  className='min-h-0'
                  onRetry={() => void members.refetch()}
                />
              )}
              {groups.length === 0 && (
                <FieldDescription>
                  {t('No groups in the current plan')}
                </FieldDescription>
              )}
            </Field>
          }
        />
      )}
      <Dialog
        open={plaintext.length > 0}
        onOpenChange={(open) => {
          if (!open) setPlaintext([])
        }}
        title={t('Team Key')}
        contentClassName='sm:max-w-md'
        contentHeight='auto'
        bodyClassName='space-y-4'
      >
        <p className='text-muted-foreground text-sm'>
          {t('Copy it now; it can be revealed again by the owning member')}
        </p>
        {plaintext.map((key) => (
          <div
            key={key}
            className='bg-muted/50 flex min-w-0 items-center gap-2 rounded border p-3'
          >
            <code className='min-w-0 flex-1 text-xs break-all'>{key}</code>
            <CopyButton value={key} />
          </div>
        ))}
      </Dialog>
      <ConfirmDialog
        open={Boolean(revokeTarget)}
        onOpenChange={(open) => {
          if (!open && !submitting.current) setRevokeTarget(null)
        }}
        title={t('Revoke team key')}
        desc={t('The key stops working immediately')}
        confirmText={t('Revoke')}
        destructive
        isLoading={pending}
        handleConfirm={() => {
          if (!revokeTarget) return
          const id = revokeTarget.id
          void runKeyAction(async () => {
            requireServerSuccess(await revokeTeamToken(id))
            setRevokeTarget(null)
            toast.success(t('Team key revoked'))
            await tokens.refetch()
          }, t('Failed to revoke team key'))
        }}
      />
    </TeamPage>
  )
}
