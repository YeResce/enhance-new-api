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

import { StatusBadge } from '@/components/status-badge'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { TitledCard } from '@/components/ui/titled-card'
import { Button } from '@/components/ui/button'
import { formatQuota } from '@/lib/format'
import { handleServerError } from '@/lib/handle-server-error'
import { getTeamUsageMembers, getTeamUsageRecords } from '../api'
import type { TeamUsageMemberRow, TeamUsageRecord } from '../types'

// TeamUsage renders the per-member and per-request views (§10.2 用量).
// Managers with view_usage see everyone; members see their own records.
export function TeamUsage() {
  const { t } = useTranslation()
  const [memberRows, setMemberRows] = useState<TeamUsageMemberRow[]>([])
  const [records, setRecords] = useState<TeamUsageRecord[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [canViewAll, setCanViewAll] = useState(false)

  const pageSize = 10

  const load = useCallback(
    async (targetPage: number) => {
      try {
        const membersRes = await getTeamUsageMembers()
        if (membersRes.success && membersRes.data) {
          setMemberRows(membersRes.data)
        }
        const recordsRes = await getTeamUsageRecords(targetPage, pageSize)
        if (recordsRes.success && recordsRes.data) {
          setRecords(recordsRes.data.items || [])
          setTotal(recordsRes.data.total || 0)
        }
        setCanViewAll(true)
      } catch (error) {
        // view_usage 缺失时接口仅返回自身视图，静默降级
        setCanViewAll(false)
        try {
          const recordsRes = await getTeamUsageRecords(targetPage, pageSize)
          if (recordsRes.success && recordsRes.data) {
            setRecords(recordsRes.data.items || [])
            setTotal(recordsRes.data.total || 0)
          }
        } catch (nested) {
          handleServerError(nested)
        }
        handleServerError(error)
      }
    },
    [pageSize]
  )

  useEffect(() => {
    void load(page)
  }, [load, page])

  const totalPages = Math.max(1, Math.ceil(total / pageSize))

  return (
    <div className='flex flex-col gap-4'>
      <TitledCard
        title={t('Usage by member')}
        icon={<span />}
        disableHoverEffect
        contentClassName='space-y-3'
      >
        <div className='overflow-x-auto'>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('Member ID')}</TableHead>
                <TableHead>{t('Requests')}</TableHead>
                <TableHead>{t('Base used')}</TableHead>
                <TableHead>{t('Add-on used')}</TableHead>
                <TableHead>{t('Standard Tokens')}</TableHead>
                <TableHead>{t('Base limit')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {memberRows.map((row) => (
                <TableRow key={row.member_id}>
                  <TableCell>{row.member_id}</TableCell>
                  <TableCell>{row.requests}</TableCell>
                  <TableCell>{formatQuota(row.cycle_base_used)}</TableCell>
                  <TableCell>{formatQuota(row.cycle_addon_used)}</TableCell>
                  <TableCell>{row.standard_tokens}</TableCell>
                  <TableCell>
                    {row.base_limit > 0 ? formatQuota(row.base_limit) : t('Unlimited')}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </TitledCard>

      <TitledCard
        title={t('Usage by request')}
        description={
          canViewAll ? undefined : t('Showing your own usage only')
        }
        icon={<span />}
        disableHoverEffect
        contentClassName='space-y-3'
      >
        <div className='overflow-x-auto'>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('Time')}</TableHead>
                <TableHead>{t('Member ID')}</TableHead>
                <TableHead>{t('Model')}</TableHead>
                <TableHead>{t('Tokens')}</TableHead>
                <TableHead>{t('Quota')}</TableHead>
                <TableHead>{t('Status')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {records.map((record) => (
                <TableRow key={record.id}>
                  <TableCell>
                    {new Date(record.created_at * 1000).toLocaleString()}
                  </TableCell>
                  <TableCell>{record.member_id}</TableCell>
                  <TableCell>{record.model}</TableCell>
                  <TableCell>{record.total_tokens}</TableCell>
                  <TableCell>{formatQuota(record.quota)}</TableCell>
                  <TableCell>
                    <StatusBadge
                      label={t(record.status.toUpperCase())}
                      variant={
                        record.status === 'consumed' ? 'success' : 'neutral'
                      }
                      copyable={false}
                    />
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
      </TitledCard>
    </div>
  )
}
