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
import {
  keepPreviousData,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import type { ColumnDef, PaginationState } from '@tanstack/react-table'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { ArcoCard } from '@/components/arco'
import { Button } from '@/components/ui/button'
import { toIntlLocale } from '@/i18n/languages'
import { formatNumber, formatTimestampToDate } from '@/lib/format'
import { handleServerError } from '@/lib/handle-server-error'
import { requireServerSuccess } from '@/lib/server-error-message'

import {
  approveTeamJoinRequest,
  listTeamJoinRequests,
  rejectTeamJoinRequest,
} from '../api'
import { teamScope } from '../queries'
import type { TeamInvitation, TeamSelfData } from '../types'
import { TeamDataList } from './team-data-list'

export function TeamJoinRequests(props: {
  self: TeamSelfData
  onRefresh: () => Promise<void>
}) {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const queryClient = useQueryClient()
  const [pagination, setPagination] = useState<PaginationState>({
    pageIndex: 0,
    pageSize: 10,
  })
  const processingIds = useRef(new Set<number>())
  const [processing, setProcessing] = useState<ReadonlySet<number>>(new Set())
  const requests = useQuery({
    queryKey: [...teamScope(props.self), 'requests', pagination],
    queryFn: async () =>
      requireServerSuccess(
        await listTeamJoinRequests(
          pagination.pageIndex + 1,
          pagination.pageSize
        )
      ).data,
    placeholderData: keepPreviousData,
    meta: { errorToast: false },
  })
  const total = requests.data?.total ?? 0
  const pageIndex = Math.min(
    pagination.pageIndex,
    Math.max(0, Math.ceil(total / pagination.pageSize) - 1)
  )
  if (
    requests.isSuccess &&
    !requests.isPlaceholderData &&
    pageIndex !== pagination.pageIndex
  ) {
    setPagination({ ...pagination, pageIndex })
  }

  const decide = async (id: number, approve: boolean) => {
    if (processingIds.current.has(id)) return
    processingIds.current.add(id)
    setProcessing(new Set(processingIds.current))
    try {
      requireServerSuccess(
        await (approve ? approveTeamJoinRequest(id) : rejectTeamJoinRequest(id))
      )
      toast.success(
        approve ? t('Join request approved') : t('Join request rejected')
      )
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: teamScope(props.self) }),
        props.onRefresh(),
      ])
    } catch (error) {
      handleServerError(
        error,
        approve
          ? t('Failed to approve join request')
          : t('Failed to reject join request')
      )
    } finally {
      processingIds.current.delete(id)
      setProcessing(new Set(processingIds.current))
    }
  }

  const columns: ColumnDef<TeamInvitation>[] = [
    {
      id: 'applicant',
      header: t('Applicant'),
      meta: { mobileTitle: true },
      cell: ({ row: { original: request } }) => (
        <span className='font-medium [overflow-wrap:anywhere]'>
          {request.invitee_hint ||
            `#${formatNumber(request.invitee_user_id, locale)}`}
        </span>
      ),
    },
    {
      id: 'applied',
      header: t('Applied at'),
      cell: ({ row }) => formatTimestampToDate(row.original.created_at),
    },
    {
      id: 'actions',
      header: t('Actions'),
      cell: ({ row: { original: request } }) => (
        <div className='flex flex-wrap justify-end gap-2'>
          <Button
            size='sm'
            disabled={processing.has(request.id)}
            onClick={() => void decide(request.id, true)}
          >
            {t('Approve')}
          </Button>
          <Button
            size='sm'
            variant='outline'
            disabled={processing.has(request.id)}
            onClick={() => void decide(request.id, false)}
          >
            {t('Reject')}
          </Button>
        </div>
      ),
    },
  ]

  return (
    <ArcoCard>
      <TeamDataList
        rows={requests.data?.items ?? []}
        columns={columns}
        isPending={requests.isPending || requests.isPlaceholderData}
        isError={requests.isError}
        retry={() => void requests.refetch()}
        emptyTitle={t('No pending join requests')}
        pagination={{ state: pagination, onChange: setPagination, total }}
      />
    </ArcoCard>
  )
}
