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
import type { ColumnDef, PaginationState } from '@tanstack/react-table'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/confirm-dialog'
import { DataTablePage, useDataTable } from '@/components/data-table'
import { Dialog } from '@/components/dialog'
import { StatusBadge } from '@/components/status-badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { formatQuota } from '@/lib/format'
import { handleServerError } from '@/lib/handle-server-error'

import {
  adjustTeamQuota,
  getAdminTeams,
  getTeamLedger,
  invalidateTeamSubscription,
  type AdminTeam,
  type AdminTeamLedgerEntry,
} from '../api'

// TeamTeamsAdmin lists teams and offers quota compensation plus subscription
// invalidation, both audited (§9.3, §10.1 团队列表).
export function TeamTeamsAdmin() {
  const { t } = useTranslation()
  const [teams, setTeams] = useState<AdminTeam[]>([])
  const [total, setTotal] = useState(0)
  const [pagination, setPagination] = useState<PaginationState>({
    pageIndex: 0,
    pageSize: 20,
  })
  const [searchInput, setSearchInput] = useState('')
  const [keyword, setKeyword] = useState('')
  const [loading, setLoading] = useState(true)
  const [adjustTarget, setAdjustTarget] = useState<AdminTeam | null>(null)
  const [adjustQuota, setAdjustQuota] = useState(0)
  const [adjustReason, setAdjustReason] = useState('')
  const [invalidateTarget, setInvalidateTarget] = useState<AdminTeam | null>(
    null
  )
  const [ledgerTarget, setLedgerTarget] = useState<AdminTeam | null>(null)
  const [ledger, setLedger] = useState<AdminTeamLedgerEntry[]>([])

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await getAdminTeams(
        keyword,
        pagination.pageIndex + 1,
        pagination.pageSize
      )
      if (res.success && res.data) {
        setTeams(res.data.items || [])
        setTotal(res.data.total || 0)
      } else {
        handleServerError(res, t('Failed to load teams'))
      }
    } catch (error) {
      handleServerError(error, t('Failed to load teams'))
    } finally {
      setLoading(false)
    }
  }, [keyword, pagination.pageIndex, pagination.pageSize, t])

  useEffect(() => {
    void load()
  }, [load])

  const handleAdjust = async () => {
    if (!adjustTarget) return
    if (!adjustReason.trim()) {
      toast.error(t('A reason is required to adjust team quota'))
      return
    }
    try {
      const res = await adjustTeamQuota(
        adjustTarget.id,
        adjustQuota,
        adjustReason.trim()
      )
      if (res.success) {
        toast.success(t('Team quota adjusted'))
        setAdjustTarget(null)
        setAdjustQuota(0)
        setAdjustReason('')
      } else {
        handleServerError(res, t('Failed to adjust team quota'))
      }
    } catch (error) {
      handleServerError(error, t('Failed to adjust team quota'))
    }
  }

  const handleInvalidate = async () => {
    if (!invalidateTarget) return
    try {
      const res = await invalidateTeamSubscription(invalidateTarget.id)
      if (res.success) {
        toast.success(t('Team subscription invalidated'))
        setInvalidateTarget(null)
        await load()
      } else {
        handleServerError(res, t('Failed to invalidate team subscription'))
      }
    } catch (error) {
      handleServerError(error, t('Failed to invalidate team subscription'))
    }
  }

  const openLedger = useCallback(async (team: AdminTeam) => {
    setLedgerTarget(team)
    try {
      const res = await getTeamLedger(team.id, 1, 50)
      if (res.success && res.data) {
        setLedger(res.data.items || [])
      }
    } catch (error) {
      handleServerError(error)
    }
  }, [])

  const columns = useMemo<ColumnDef<AdminTeam>[]>(
    () => [
      {
        accessorKey: 'name',
        header: t('Team'),
        meta: { mobileTitle: true },
        cell: ({ row }) => (
          <span className='font-medium'>{row.original.name}</span>
        ),
      },
      {
        accessorKey: 'owner_id',
        header: t('Owner ID'),
      },
      {
        accessorKey: 'status',
        header: t('Status'),
        cell: ({ row }) => (
          <StatusBadge
            label={t(row.original.status.toUpperCase())}
            variant={row.original.status === 'active' ? 'success' : 'neutral'}
            copyable={false}
          />
        ),
      },
      {
        id: 'actions',
        header: t('Actions'),
        cell: ({ row }) => (
          <div className='flex justify-end gap-2'>
            <Button
              size='sm'
              variant='outline'
              onClick={() => setAdjustTarget(row.original)}
            >
              {t('Adjust quota')}
            </Button>
            <Button
              size='sm'
              variant='outline'
              onClick={() => void openLedger(row.original)}
            >
              {t('Ledger')}
            </Button>
            <Button
              size='sm'
              variant='destructive'
              onClick={() => setInvalidateTarget(row.original)}
            >
              {t('Invalidate subscription')}
            </Button>
          </div>
        ),
        meta: { pinned: 'right' },
      },
    ],
    [openLedger, t]
  )
  const { table } = useDataTable({
    data: teams,
    columns,
    pagination,
    onPaginationChange: setPagination,
    manualPagination: true,
    totalCount: total,
  })

  return (
    <>
      <DataTablePage
        table={table}
        columns={columns}
        isLoading={loading}
        emptyTitle={t('No teams available')}
        emptyDescription={
          keyword
            ? t('No teams match your search')
            : t('Teams that have been created will appear here')
        }
        skeletonKeyPrefix='admin-teams'
        applyHeaderSize
        toolbar={
          <div className='flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between'>
            <form
              className='flex flex-col gap-2 sm:flex-row'
              onSubmit={(event) => {
                event.preventDefault()
                setPagination((current) => ({ ...current, pageIndex: 0 }))
                setKeyword(searchInput.trim())
              }}
            >
              <Input
                value={searchInput}
                placeholder={t('Search teams by name')}
                aria-label={t('Search teams by name')}
                onChange={(event) => setSearchInput(event.target.value)}
                className='min-w-0 sm:max-w-sm'
              />
              <Button type='submit' variant='outline'>
                {t('Search')}
              </Button>
            </form>
          </div>
        }
      />
      <Dialog
        open={!!adjustTarget}
        onOpenChange={(open) => {
          if (!open) setAdjustTarget(null)
        }}
        title={t('Adjust quota')}
        contentClassName='sm:max-w-sm'
        contentHeight='auto'
        bodyClassName='space-y-3'
      >
        <div className='space-y-1'>
          <Label htmlFor='adjust-quota'>{t('Quota delta')}</Label>
          <Input
            id='adjust-quota'
            type='number'
            value={adjustQuota}
            onChange={(e) => setAdjustQuota(Number(e.target.value) || 0)}
          />
        </div>
        <div className='space-y-1'>
          <Label htmlFor='adjust-reason'>{t('Reason')}</Label>
          <Textarea
            id='adjust-reason'
            rows={3}
            value={adjustReason}
            onChange={(e) => setAdjustReason(e.target.value)}
            placeholder={t('Required, recorded in the audit log')}
          />
        </div>
        <Button className='w-full' onClick={() => void handleAdjust()}>
          {t('Confirm')}
        </Button>
      </Dialog>

      <Dialog
        open={!!ledgerTarget}
        onOpenChange={(open) => {
          if (!open) setLedgerTarget(null)
        }}
        title={t('Reconciliation ledger')}
        contentClassName='sm:max-w-lg'
        contentHeight='auto'
        bodyClassName='space-y-3'
      >
        <div className='max-h-80 space-y-2 overflow-y-auto'>
          {ledger.map((entry) => (
            <div
              key={entry.id}
              className='bg-muted/50 flex items-center justify-between rounded-md border p-2 text-xs'
            >
              <div>
                <span className='font-medium'>{entry.kind}</span>
                <span className='text-muted-foreground ml-2'>
                  {new Date(entry.created_at * 1000).toLocaleString()}
                </span>
                {entry.note && (
                  <div className='text-muted-foreground'>{entry.note}</div>
                )}
              </div>
              <div className='text-right'>
                <div>{formatQuota(entry.delta)}</div>
                <div className='text-muted-foreground'>
                  → {formatQuota(entry.balance_after)}
                </div>
              </div>
            </div>
          ))}
          {ledger.length === 0 && (
            <p className='text-muted-foreground py-4 text-center text-sm'>
              {t('No ledger entries')}
            </p>
          )}
        </div>
      </Dialog>

      <ConfirmDialog
        open={!!invalidateTarget}
        onOpenChange={(open) => {
          if (!open) setInvalidateTarget(null)
        }}
        title={t('Invalidate subscription')}
        desc={t(
          'The subscription is cancelled, team keys are disabled and members are suspended'
        )}
        confirmText={t('Confirm')}
        handleConfirm={() => void handleInvalidate()}
      />
    </>
  )
}
