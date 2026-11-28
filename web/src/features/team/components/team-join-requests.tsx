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
import { EmptyState } from '@/components/empty-state'
import { handleServerError } from '@/lib/handle-server-error'
import {
  approveTeamJoinRequest,
  listTeamJoinRequests,
  rejectTeamJoinRequest,
} from '../api'
import type { TeamInvitation, TeamSelfData } from '../types'

interface Props {
  self: TeamSelfData
  onRefresh: () => void | Promise<void>
}

// TeamJoinRequests approves or rejects link applications (§10.2 申请审批).
// Approving picks the first available seat; without one the member lands in
// pending_activation.
export function TeamJoinRequests(props: Props) {
  const { t } = useTranslation()
  const [requests, setRequests] = useState<TeamInvitation[]>([])
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    try {
      const res = await listTeamJoinRequests(1, 50)
      if (res.success && res.data) {
        setRequests(res.data.items || [])
      }
    } catch (error) {
      handleServerError(error)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const handleApprove = async (request: TeamInvitation) => {
    try {
      const res = await approveTeamJoinRequest(request.id)
      if (res.success) {
        toast.success(t('Join request approved'))
        await Promise.all([load(), props.onRefresh()])
      } else {
        handleServerError(res, t('Failed to approve join request'))
      }
    } catch (error) {
      handleServerError(error, t('Failed to approve join request'))
    }
  }

  const handleReject = async (request: TeamInvitation) => {
    try {
      const res = await rejectTeamJoinRequest(request.id)
      if (res.success) {
        toast.success(t('Join request rejected'))
        await load()
      } else {
        handleServerError(res, t('Failed to reject join request'))
      }
    } catch (error) {
      handleServerError(error, t('Failed to reject join request'))
    }
  }

  return (
    <TitledCard
      title={t('Join Requests')}
      description={t(
        'Link applications wait for approval; with a spare seat the member activates immediately'
      )}
      icon={<span />}
      disableHoverEffect
      contentClassName='space-y-4'
    >
      {loading && <p className='text-muted-foreground py-6 text-sm'>{t('Loading')}</p>}
      {!loading && requests.length === 0 && (
        <EmptyState
          title={t('No pending join requests')}
          className='py-10'
        />
      )}
      {!loading && requests.length > 0 && (
        <div className='overflow-x-auto'>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('Applicant')}</TableHead>
                <TableHead>{t('Applied at')}</TableHead>
                <TableHead className='text-right'>{t('Actions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {requests.map((request) => (
                <TableRow key={request.id}>
                  <TableCell className='font-medium'>
                    {request.invitee_hint || `#${request.invitee_user_id}`}
                  </TableCell>
                  <TableCell>
                    {new Date(request.created_at * 1000).toLocaleString()}
                  </TableCell>
                  <TableCell className='text-right'>
                    <div className='flex justify-end gap-2'>
                      <Button
                        size='sm'
                        onClick={() => void handleApprove(request)}
                      >
                        {t('Approve')}
                      </Button>
                      <Button
                        size='sm'
                        variant='outline'
                        onClick={() => void handleReject(request)}
                      >
                        {t('Reject')}
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </TitledCard>
  )
}
