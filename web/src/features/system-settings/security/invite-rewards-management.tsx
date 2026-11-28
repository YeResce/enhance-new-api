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
import type { ColumnDef, PaginationState } from '@tanstack/react-table'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { TimestampCell } from '@/components/activity-time-cell'
import { ConfirmDialog } from '@/components/confirm-dialog'
import { DataTablePage, useDataTable } from '@/components/data-table'
import { Dialog } from '@/components/dialog'
import { ErrorState } from '@/components/error-state'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { api } from '@/lib/api'
import { formatQuota } from '@/lib/format'
import { requireServerSuccess } from '@/lib/server-error-message'

import { SettingsSection } from '../components/settings-section'
import { useAbuseLabels } from './abuse-labels'

export type AbuseManagementRow = {
  id: number
  inviter_id?: number
  invitee_id?: number
  user_id?: number
  status?: string
  outcome?: string
  state?: string
  reason?: string
  action?: string
  fingerprint?: string
  ip_prefix?: string
  registration_ip?: string
  ip?: string
  user_agent?: string
  email_domain?: string
  honeypot_preview?: string
  risk_score?: number
  quota?: number
  invitee_quota?: number
  top_up_id?: number
  created_at: number
  release_at?: number
  kind?: string
  value?: string
  hits?: number
  audit_trail?: string
}
type PageResponse = {
  success: boolean
  message: string
  data: { items: AbuseManagementRow[]; total: number }
}
type ManagementTab = 'rewards' | 'events' | 'blocks'
const endpoints = {
  rewards: '/api/user/invite_rewards',
  events: '/api/user/registration_events',
  blocks: '/api/user/registration_blocks',
}

export function InviteRewardsManagement() {
  const { t } = useTranslation()
  const labels = useAbuseLabels()
  const client = useQueryClient()
  const [tab, setTab] = useState<ManagementTab>('rewards')
  const [pagination, setPagination] = useState<PaginationState>({
    pageIndex: 0,
    pageSize: 20,
  })
  const [filterDraft, setFilterDraft] = useState({
    inviter_id: '',
    status: '',
    fingerprint: '',
    ip_prefix: '',
  })
  const [filters, setFilters] = useState(filterDraft)
  const [selection, setSelection] = useState<Record<string, boolean>>({})
  const [confirmation, setConfirmation] = useState<'revoke' | 'ban' | null>(
    null
  )
  const [blockKind, setBlockKind] = useState('fingerprint')
  const [blockValue, setBlockValue] = useState('')
  const [details, setDetails] = useState<AbuseManagementRow | null>(null)
  const query = useQuery({
    queryKey: ['registration-abuse', tab, pagination, filters],
    queryFn: async () =>
      requireServerSuccess(
        (
          await api.get<PageResponse>(endpoints[tab], {
            params: {
              ...filters,
              p: pagination.pageIndex + 1,
              page_size: pagination.pageSize,
            },
          })
        ).data
      ),
  })
  const rows = query.data?.data.items ?? []
  const selectedIds = rows
    .filter((row) => selection[String(row.id)])
    .map((row) => row.id)
  const batch = useMutation({
    mutationFn: async (action: 'revoke' | 'ban') =>
      requireServerSuccess(
        (
          await api.post('/api/user/invite_rewards/batch', {
            ids: selectedIds,
            action,
          })
        ).data
      ),
    onSuccess: async () => {
      setConfirmation(null)
      setSelection({})
      toast.success(t('Operation successful'))
      await client.invalidateQueries({ queryKey: ['registration-abuse'] })
    },
  })
  const block = useMutation({
    mutationFn: async (value: { kind: string; value: string; state: string }) =>
      requireServerSuccess(
        (await api.put('/api/user/registration_blocks', value)).data
      ),
    onSuccess: async () => {
      setBlockValue('')
      await client.invalidateQueries({ queryKey: ['registration-abuse'] })
    },
  })
  const isBlocking = block.isPending
  const updateBlock = block.mutate
  const columns = useMemo<ColumnDef<AbuseManagementRow>[]>(() => {
    const result: ColumnDef<AbuseManagementRow>[] = []
    if (tab === 'rewards') {
      result.push({
        id: 'select',
        header: ({ table }) => (
          <Checkbox
            aria-label={t('Select all')}
            checked={table.getIsAllPageRowsSelected()}
            indeterminate={table.getIsSomePageRowsSelected()}
            onCheckedChange={(checked) =>
              table.toggleAllPageRowsSelected(!!checked)
            }
          />
        ),
        cell: ({ row }) => (
          <Checkbox
            aria-label={t('Select row')}
            checked={row.getIsSelected()}
            onCheckedChange={(checked) => row.toggleSelected(!!checked)}
          />
        ),
        enableSorting: false,
        size: 45,
      })
    }
    result.push({ accessorKey: 'id', header: t('ID') })
    if (tab === 'blocks') {
      result.push(
        {
          accessorKey: 'kind',
          header: t('Type'),
          cell: ({ row }) =>
            labels[row.original.kind ?? ''] ?? row.original.kind,
        },
        { accessorKey: 'value', header: t('Value') },
        {
          accessorKey: 'state',
          header: t('Status'),
          cell: ({ row }) =>
            labels[row.original.state ?? ''] ?? row.original.state,
        },
        { accessorKey: 'hits', header: t('Count') },
        {
          id: 'actions',
          header: t('Actions'),
          cell: ({ row }) => (
            <div className='flex gap-2'>
              <Button
                size='sm'
                disabled={isBlocking}
                onClick={() =>
                  updateBlock({
                    kind: row.original.kind ?? '',
                    value: row.original.value ?? '',
                    state: 'blocked',
                  })
                }
              >
                {t('Block')}
              </Button>
              <Button
                size='sm'
                variant='outline'
                disabled={isBlocking}
                onClick={() =>
                  updateBlock({
                    kind: row.original.kind ?? '',
                    value: row.original.value ?? '',
                    state: 'removed',
                  })
                }
              >
                {t('Remove')}
              </Button>
            </div>
          ),
        }
      )
    } else {
      result.push(
        { accessorKey: 'inviter_id', header: t('Inviter ID') },
        {
          id: 'invitee',
          header: t('User ID'),
          cell: ({ row }) => row.original.invitee_id ?? row.original.user_id,
        },
        {
          id: 'status',
          header: t('Status'),
          cell: ({ row }) =>
            labels[row.original.status ?? row.original.outcome ?? ''] ??
            row.original.status ??
            row.original.outcome,
        },
        {
          accessorKey: 'reason',
          header: t('Reason'),
          cell: ({ row }) =>
            labels[row.original.reason ?? ''] ?? row.original.reason,
        }
      )
      if (tab === 'rewards') {
        result.push({
          accessorKey: 'quota',
          header: t('Inviter Reward'),
          cell: ({ row }) => formatQuota(row.original.quota ?? 0),
        })
      }
      if (tab === 'events') {
        result.push({
          accessorKey: 'action',
          header: t('Action'),
          cell: ({ row }) =>
            labels[row.original.action ?? ''] ?? row.original.action,
        })
      }
      result.push(
        { accessorKey: 'fingerprint', header: t('Device fingerprint') },
        { accessorKey: 'ip_prefix', header: t('IP subnet') },
        {
          id: 'details',
          header: t('Actions'),
          cell: ({ row }) => (
            <Button
              variant='outline'
              size='sm'
              onClick={() => setDetails(row.original)}
            >
              {t('Details')}
            </Button>
          ),
        }
      )
    }
    result.push({
      accessorKey: 'created_at',
      header: t('Created At'),
      cell: ({ row }) => (
        <TimestampCell
          timestamp={row.original.created_at}
          justNowLabel={t('Just now')}
        />
      ),
    })
    return result
  }, [t, labels, tab, isBlocking, updateBlock])
  const { table } = useDataTable({
    data: rows,
    columns,
    totalCount: query.data?.data.total ?? 0,
    manualPagination: true,
    manualFiltering: true,
    enableSorting: false,
    getRowId: (row) => String(row.id),
    pagination,
    onPaginationChange: (updater) => {
      setSelection({})
      setPagination(updater)
    },
    rowSelection: selection,
    onRowSelectionChange: setSelection,
  })
  const changeTab = (value: string) => {
    if (value !== 'rewards' && value !== 'events' && value !== 'blocks') return
    setTab(value)
    setPagination({ pageIndex: 0, pageSize: 20 })
    setSelection({})
  }
  return (
    <SettingsSection title={t('Invitation rewards')}>
      <Tabs value={tab} onValueChange={changeTab}>
        <TabsList>
          <TabsTrigger value='rewards'>{t('Invitation rewards')}</TabsTrigger>
          <TabsTrigger value='events'>{t('Registration audit')}</TabsTrigger>
          <TabsTrigger value='blocks'>
            {t('Registration blacklist')}
          </TabsTrigger>
        </TabsList>
      </Tabs>
      {tab !== 'blocks' && (
        <form
          className='grid gap-3 sm:grid-cols-2 lg:grid-cols-5'
          onSubmit={(event) => {
            event.preventDefault()
            setFilters(filterDraft)
            setPagination({ pageIndex: 0, pageSize: 20 })
            setSelection({})
          }}
        >
          {(
            [
              ['inviter_id', t('Inviter ID')],
              ['status', t('Status')],
              ['fingerprint', t('Device fingerprint')],
              ['ip_prefix', t('IP subnet')],
            ] as const
          ).map(([name, label]) => (
            <div key={name}>
              <Label htmlFor={`abuse-filter-${name}`}>{label}</Label>
              {name === 'status' ? (
                <Select
                  value={filterDraft.status || 'all'}
                  onValueChange={(value) =>
                    setFilterDraft((current) => ({
                      ...current,
                      status: value === 'all' ? '' : (value ?? ''),
                    }))
                  }
                >
                  <SelectTrigger id={`abuse-filter-${name}`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value='all'>{t('All')}</SelectItem>
                    {(tab === 'rewards'
                      ? ['pending', 'qualified', 'granted', 'revoked']
                      : [
                          'registered',
                          'monitor',
                          'enforce',
                          'sent',
                          'rejected',
                          'challenged',
                          'failed',
                          'pending',
                          'qualified',
                          'granted',
                          'revoked',
                        ]
                    ).map((value) => (
                      <SelectItem key={value} value={value}>
                        {labels[value]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <Input
                  id={`abuse-filter-${name}`}
                  value={filterDraft[name]}
                  onChange={(event) =>
                    setFilterDraft((current) => ({
                      ...current,
                      [name]: event.target.value,
                    }))
                  }
                />
              )}
            </div>
          ))}
          <Button type='submit' className='self-end'>
            {t('Search')}
          </Button>
        </form>
      )}
      {tab === 'rewards' && (
        <div className='flex flex-wrap gap-2'>
          <Button
            variant='destructive'
            disabled={selectedIds.length === 0 || batch.isPending}
            onClick={() => setConfirmation('revoke')}
          >
            {t('Revoke selected rewards')}
          </Button>
          <Button
            variant='outline'
            disabled={selectedIds.length === 0 || batch.isPending}
            onClick={() => setConfirmation('ban')}
          >
            {t('Ban selected invitees')}
          </Button>
        </div>
      )}
      {tab === 'blocks' && (
        <form
          className='flex flex-wrap items-end gap-2'
          onSubmit={(event) => {
            event.preventDefault()
            block.mutate({
              kind: blockKind,
              value: blockValue,
              state: 'blocked',
            })
          }}
        >
          <div>
            <Label htmlFor='abuse-block-kind'>{t('Type')}</Label>
            <Select
              value={blockKind}
              onValueChange={(value) => value && setBlockKind(value)}
            >
              <SelectTrigger id='abuse-block-kind'>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value='fingerprint'>
                  {t('Device fingerprint')}
                </SelectItem>
                <SelectItem value='ip_prefix'>{t('IP subnet')}</SelectItem>
                <SelectItem value='email_domain'>
                  {t('Email domain')}
                </SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className='min-w-48 flex-1'>
            <Label htmlFor='abuse-block-value'>{t('Value')}</Label>
            <Input
              id='abuse-block-value'
              value={blockValue}
              onChange={(event) => setBlockValue(event.target.value)}
              required
              maxLength={255}
            />
          </div>
          <Button
            type='submit'
            disabled={block.isPending || !blockValue.trim()}
          >
            {t('Block')}
          </Button>
        </form>
      )}
      {query.isError ? (
        <ErrorState
          title={t('Failed to load data')}
          onRetry={() => void query.refetch()}
        />
      ) : (
        <DataTablePage
          table={table}
          columns={columns}
          isLoading={query.isLoading}
          isFetching={query.isFetching}
          mobileProps={{ enableRowSelection: tab === 'rewards' }}
          toolbarProps={null}
        />
      )}
      <ConfirmDialog
        open={confirmation !== null}
        onOpenChange={(open) => !open && setConfirmation(null)}
        title={
          confirmation === 'ban'
            ? t('Ban selected invitees')
            : t('Revoke selected rewards')
        }
        desc={t(
          'This affects only the selected invitation records. Revoked rewards may create debt; banned accounts lose their sessions.'
        )}
        destructive
        isLoading={batch.isPending}
        handleConfirm={() => confirmation && batch.mutate(confirmation)}
      />
      <Dialog
        open={details !== null}
        onOpenChange={(open) => !open && setDetails(null)}
        title={t('Details')}
        contentHeight='auto'
        bodyClassName='space-y-3'
      >
        {details && (
          <dl className='grid gap-2 text-sm break-all'>
            {(
              [
                [t('IP address'), details.ip ?? details.registration_ip],
                [t('IP subnet'), details.ip_prefix],
                [t('Device fingerprint'), details.fingerprint],
                [t('User agent'), details.user_agent],
                [t('Email domain'), details.email_domain],
                [t('Risk score'), details.risk_score],
                [t('Honeypot'), details.honeypot_preview],
                [t('Order ID'), details.top_up_id],
                [
                  t('Inviter Reward'),
                  details.quota === undefined
                    ? undefined
                    : formatQuota(details.quota),
                ],
                [
                  t('Invitee Reward'),
                  details.invitee_quota === undefined
                    ? undefined
                    : formatQuota(details.invitee_quota),
                ],
              ] as const
            ).map(([label, value]) =>
              value !== undefined && value !== '' ? (
                <div key={label}>
                  <dt className='text-muted-foreground'>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ) : null
            )}
          </dl>
        )}
      </Dialog>
    </SettingsSection>
  )
}
