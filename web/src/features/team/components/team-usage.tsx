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
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import type { ColumnDef, PaginationState } from '@tanstack/react-table'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { ArcoCard, ArcoTag } from '@/components/arco'
import { toIntlLocale } from '@/i18n/languages'
import { formatNumber, formatQuota, formatTimestampToDate } from '@/lib/format'
import { requireServerSuccess } from '@/lib/server-error-message'

import { getTeamUsageMembers, getTeamUsageRecords } from '../api'
import { teamMembersQuery, teamScope } from '../queries'
import type {
  TeamSelfData,
  TeamUsageMemberRow,
  TeamUsageRecord,
} from '../types'
import { TeamDataList } from './team-data-list'
import { TeamUsageSummary } from './team-usage-summary'

export function TeamUsage(props: {
  self: TeamSelfData
  canViewTeamUsage: boolean
}) {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const [pagination, setPagination] = useState<PaginationState>({
    pageIndex: 0,
    pageSize: 10,
  })
  const scope = teamScope(props.self)
  const canView = props.canViewTeamUsage
  const members = useQuery({
    ...teamMembersQuery(props.self),
    enabled: canView,
  })
  const memberUsage = useQuery({
    queryKey: [...scope, 'member-usage'],
    queryFn: async () =>
      (requireServerSuccess(await getTeamUsageMembers()).data ?? []).map(
        (row) => ({ ...row, id: row.member_id })
      ),
    enabled: canView,
    meta: { errorToast: false },
  })
  const records = useQuery({
    queryKey: [...scope, 'request-records', pagination],
    queryFn: async () =>
      requireServerSuccess(
        await getTeamUsageRecords(pagination.pageIndex + 1, pagination.pageSize)
      ).data,
    placeholderData: keepPreviousData,
    meta: { errorToast: false },
  })
  const memberById = new Map(members.data?.map((member) => [member.id, member]))
  const memberLabel = (id: number) => {
    const member = memberById.get(id)
    return (
      member?.display_name || member?.username || `#${formatNumber(id, locale)}`
    )
  }

  const memberColumns: ColumnDef<TeamUsageMemberRow & { id: number }>[] = [
    {
      id: 'member',
      header: t('Member'),
      meta: { mobileTitle: true },
      cell: ({ row }) => memberLabel(row.original.member_id),
    },
    {
      id: 'requests',
      header: t('Requests'),
      cell: ({ row }) => formatNumber(row.original.requests, locale),
    },
    {
      id: 'base',
      header: t('Base used'),
      cell: ({ row }) => formatQuota(row.original.cycle_base_used),
    },
    {
      id: 'addon',
      header: t('Add-on used'),
      cell: ({ row }) => formatQuota(row.original.cycle_addon_used),
    },
    {
      id: 'tokens',
      header: t('Standard Tokens'),
      cell: ({ row }) => formatNumber(row.original.standard_tokens, locale),
    },
    {
      id: 'limit',
      header: t('Base limit'),
      cell: ({ row }) =>
        row.original.base_limit > 0
          ? formatQuota(row.original.base_limit)
          : t('Unlimited'),
    },
  ]
  const recordColumns: ColumnDef<TeamUsageRecord>[] = [
    {
      id: 'model',
      header: t('Model'),
      meta: { mobileTitle: true },
      cell: ({ row }) => row.original.model,
    },
    {
      id: 'time',
      header: t('Time'),
      cell: ({ row }) => formatTimestampToDate(row.original.created_at),
    },
    {
      id: 'tokens',
      header: t('Tokens'),
      cell: ({ row }) => formatNumber(row.original.total_tokens, locale),
    },
    {
      id: 'quota',
      header: t('Quota'),
      cell: ({ row }) => formatQuota(row.original.quota),
    },
    {
      id: 'status',
      header: t('Status'),
      meta: { mobileBadge: true },
      cell: ({ row: { original: record } }) => (
        <ArcoTag
          dot
          tone={record.status === 'consumed' ? 'success' : 'neutral'}
        >
          {t(record.status.toUpperCase())}
        </ArcoTag>
      ),
    },
  ]
  if (canView) {
    recordColumns.splice(2, 0, {
      id: 'member',
      header: t('Member'),
      cell: ({ row }) => memberLabel(row.original.member_id),
    })
  }

  return (
    <>
      <TeamUsageSummary self={props.self} canViewTeamUsage={canView} />
      {canView && (
        <ArcoCard title={t('Usage by member')}>
          <TeamDataList
            columns={memberColumns}
            rows={memberUsage.data ?? []}
            isPending={memberUsage.isPending}
            isError={memberUsage.isError}
            retry={() => void memberUsage.refetch()}
          />
        </ArcoCard>
      )}
      <ArcoCard title={t('Usage by request')}>
        {!canView && (
          <p className='text-muted-foreground mb-3 text-sm'>
            {t('Showing your own usage only')}
          </p>
        )}
        <TeamDataList
          columns={recordColumns}
          rows={records.data?.items ?? []}
          isPending={records.isPending || records.isPlaceholderData}
          isError={records.isError}
          retry={() => void records.refetch()}
          pagination={{
            state: pagination,
            onChange: setPagination,
            total: records.data?.total ?? 0,
          }}
        />
      </ArcoCard>
    </>
  )
}
