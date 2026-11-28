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
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { TitledCard } from '@/components/ui/titled-card'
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
  const [page, setPage] = useState(1)
  const [keyword, setKeyword] = useState('')
  const [adjustTarget, setAdjustTarget] = useState<AdminTeam | null>(null)
  const [adjustQuota, setAdjustQuota] = useState(0)
  const [adjustReason, setAdjustReason] = useState('')
  const [invalidateTarget, setInvalidateTarget] = useState<AdminTeam | null>(
    null
  )
  const [ledgerTarget, setLedgerTarget] = useState<AdminTeam | null>(null)
  const [ledger, setLedger] = useState<AdminTeamLedgerEntry[]>([])

  const pageSize = 20

  const load = useCallback(
    async (targetPage: number) => {
      try {
        const res = await getAdminTeams(keyword, targetPage, pageSize)
        if (res.success && res.data) {
          setTeams(res.data.items || [])
          setTotal(res.data.total || 0)
        }
      } catch (error) {
        handleServerError(error)
      }
    },
    [keyword]
  )

  useEffect(() => {
    void load(page)
  }, [load, page])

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
        await load(page)
      } else {
        handleServerError(res, t('Failed to invalidate team subscription'))
      }
    } catch (error) {
      handleServerError(error, t('Failed to invalidate team subscription'))
    }
  }

  const openLedger = async (team: AdminTeam) => {
    setLedgerTarget(team)
    try {
      const res = await getTeamLedger(team.id, 1, 50)
      if (res.success && res.data) {
        setLedger(res.data.items || [])
      }
    } catch (error) {
      handleServerError(error)
    }
  }

  const totalPages = Math.max(1, Math.ceil(total / pageSize))

  return (
    <TitledCard
      title={t('Teams')}
      description={t(
        'Quota adjustments require a reason and are audited (§12)'
      )}
      icon={<span />}
      disableHoverEffect
      contentClassName='space-y-4'
    >
      <div className='flex gap-2'>
        <Input
          value={keyword}
          placeholder={t('Search teams by name')}
          onChange={(e) => setKeyword(e.target.value)}
        />
        <Button variant='outline' onClick={() => setPage(1)}>
          {t('Search')}
        </Button>
      </div>

      <div className='overflow-x-auto'>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('Team')}</TableHead>
              <TableHead>{t('Owner ID')}</TableHead>
              <TableHead>{t('Status')}</TableHead>
              <TableHead className='text-right'>{t('Actions')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {teams.map((team) => (
              <TableRow key={team.id}>
                <TableCell className='font-medium'>{team.name}</TableCell>
                <TableCell>{team.owner_id}</TableCell>
                <TableCell>
                  <StatusBadge
                    label={t(team.status.toUpperCase())}
                    variant={team.status === 'active' ? 'success' : 'neutral'}
                    copyable={false}
                  />
                </TableCell>
                <TableCell className='text-right'>
                  <div className='flex justify-end gap-2'>
                    <Button
                      size='sm'
                      variant='outline'
                      onClick={() => setAdjustTarget(team)}
                    >
                      {t('Adjust quota')}
                    </Button>
                    <Button
                      size='sm'
                      variant='outline'
                      onClick={() => void openLedger(team)}
                    >
                      {t('Ledger')}
                    </Button>
                    <Button
                      size='sm'
                      variant='destructive'
                      onClick={() => setInvalidateTarget(team)}
                    >
                      {t('Invalidate subscription')}
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      {totalPages > 1 && (
        <div className='flex items-center justify-end gap-2'>
          <Button
            size='sm'
            variant='outline'
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            {t('Previous Page')}
          </Button>
          <span className='text-muted-foreground text-xs'>
            {page} / {totalPages}
          </span>
          <Button
            size='sm'
            variant='outline'
            disabled={page >= totalPages}
            onClick={() => setPage((p) => p + 1)}
          >
            {t('Next Page')}
          </Button>
        </div>
      )}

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
    </TitledCard>
  )
}
