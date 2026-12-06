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
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { ArcoCard, ArcoTag } from '@/components/arco'
import { ConfirmDialog } from '@/components/confirm-dialog'
import { ErrorState } from '@/components/error-state'
import { SectionPageLayout } from '@/components/layout'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Field, FieldLabel, FieldLegend, FieldSet } from '@/components/ui/field'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import {
  SecureVerificationDialog,
  useSecureVerification,
} from '@/features/auth/secure-verification'
import { hasPermission } from '@/lib/admin-permissions'
import { api } from '@/lib/api'
import { handleServerError } from '@/lib/handle-server-error'
import {
  createServerError,
  getServerErrorMessage,
  requireServerSuccess,
} from '@/lib/server-error-message'
import { useAuthStore } from '@/stores/auth-store'

import {
  addAdminSupportTicketNote,
  getAdminSupportTicket,
  getSupportTicketAssignees,
  getSupportTicketReplyTemplates,
  getUserSupportTicket,
  replyToAdminSupportTicket,
  replyToUserSupportTicket,
  updateAdminSupportTicket,
  updateUserSupportTicketStatus,
} from './api'
import { TicketConversation } from './components/ticket-conversation'
import {
  SUPPORT_TICKET_CATEGORY_LABELS,
  SUPPORT_TICKET_PRIORITY_LABELS,
  SUPPORT_TICKET_STATUS_LABELS,
  getSupportTicketPriorityTone,
  getSupportTicketStatusTone,
} from './constants'
import { formatSupportTicketTime } from './lib/format'
import {
  SUPPORT_TICKET_PRIORITIES,
  SUPPORT_TICKET_STATUSES,
  type SupportTicketPriority,
  type SupportTicketStatus,
} from './types'

type TicketDetailPageProps = {
  ticketId: number
  admin: boolean
}

export function TicketDetailPage(props: TicketDetailPageProps) {
  const { t, i18n } = useTranslation()
  const queryClient = useQueryClient()
  const user = useAuthStore((state) => state.auth.user)
  const canOperate = props.admin
    ? hasPermission(user, 'support_ticket', 'operate')
    : false
  const queryKey = [
    'support-ticket',
    props.admin ? 'admin' : 'user',
    props.ticketId,
  ]
  const [sending, setSending] = useState(false)
  const [updating, setUpdating] = useState(false)
  const [statusToConfirm, setStatusToConfirm] =
    useState<SupportTicketStatus | null>(null)
  const [appealDecision, setAppealDecision] = useState<
    'approved' | 'rejected' | null
  >(null)
  const [appealNote, setAppealNote] = useState('')
  const verification = useSecureVerification()
  const ticketQuery = useQuery({
    queryKey,
    queryFn: async () => {
      const response = requireServerSuccess(
        props.admin
          ? await getAdminSupportTicket(props.ticketId)
          : await getUserSupportTicket(props.ticketId)
      )
      if (!response.data) {
        throw createServerError(response, t('Failed to load ticket'))
      }
      await queryClient.invalidateQueries({
        queryKey: props.admin ? ['admin-support-tickets'] : ['support-tickets'],
        refetchType: 'none',
      })
      return response.data
    },
  })
  const assigneesQuery = useQuery({
    queryKey: ['support-ticket-assignees'],
    enabled: canOperate,
    queryFn: async () => {
      const response = requireServerSuccess(await getSupportTicketAssignees())
      if (!response.data) {
        throw createServerError(response, t('Failed to load ticket assignees'))
      }
      return response.data
    },
  })
  const templatesQuery = useQuery({
    queryKey: ['support-ticket-reply-templates'],
    enabled: canOperate,
    queryFn: async () => {
      const response = requireServerSuccess(
        await getSupportTicketReplyTemplates()
      )
      if (!response.data) {
        throw createServerError(response, t('Failed to load quick replies'))
      }
      return response.data
    },
  })
  const detail = ticketQuery.data
  const ticket = detail?.ticket
  const appeal = detail?.appeal

  async function decideAppeal() {
    if (!ticket || !appealDecision || !appealNote.trim()) return
    setUpdating(true)
    try {
      const proof = await verification.requestVerification({
        scope: 'admin.user.restriction',
        context: {
          user_id: ticket.user_id,
          action:
            appealDecision === 'approved' ? 'approve_appeal' : 'reject_appeal',
          reference: String(ticket.id),
        },
        title: t(
          appealDecision === 'approved' ? 'Approve appeal' : 'Reject appeal'
        ),
      })
      if (!proof) return
      requireServerSuccess(
        (
          await api.post(
            `/api/admin/tickets/${ticket.id}/appeal-decision`,
            {
              decision: appealDecision,
              note: appealNote.trim(),
            },
            {
              headers: { 'X-Security-Proof': proof.proof_token },
              singleUseAuthorization: true,
            }
          )
        ).data
      )
      setAppealDecision(null)
      await refreshTicket()
      toast.success(t('Appeal reviewed'))
    } catch (error) {
      handleServerError(error, t('Failed to review appeal'))
    } finally {
      setUpdating(false)
    }
  }

  async function refreshTicket() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey }),
      queryClient.invalidateQueries({ queryKey: ['support-tickets'] }),
      queryClient.invalidateQueries({ queryKey: ['admin-support-tickets'] }),
    ])
  }

  async function sendMessage(
    body: string,
    internal: boolean
  ): Promise<boolean> {
    setSending(true)
    try {
      let response
      if (props.admin && internal) {
        response = await addAdminSupportTicketNote(props.ticketId, body)
      } else if (props.admin) {
        response = await replyToAdminSupportTicket(props.ticketId, body)
      } else {
        response = await replyToUserSupportTicket(props.ticketId, body)
      }
      requireServerSuccess(response)
      await refreshTicket()
      toast.success(t(internal ? 'Internal note added' : 'Reply sent'))
      return true
    } catch (error) {
      handleServerError(error, t('Failed to send reply'))
      return false
    } finally {
      setSending(false)
    }
  }

  async function updateTicket(update: {
    status?: SupportTicketStatus
    priority?: SupportTicketPriority
    assignee_id?: number
  }) {
    setUpdating(true)
    try {
      requireServerSuccess(
        await updateAdminSupportTicket(props.ticketId, update)
      )
      await refreshTicket()
      toast.success(t('Ticket updated'))
    } catch (error) {
      handleServerError(error, t('Failed to update ticket'))
    } finally {
      setUpdating(false)
    }
  }

  async function updateCustomerStatus(status: SupportTicketStatus | null) {
    if (!status) return
    setUpdating(true)
    try {
      requireServerSuccess(
        await updateUserSupportTicketStatus(props.ticketId, status)
      )
      await refreshTicket()
      toast.success(
        t(status === 'closed' ? 'Ticket closed' : 'Ticket reopened')
      )
      setStatusToConfirm(null)
    } catch (error) {
      handleServerError(error, t('Failed to update ticket'))
    } finally {
      setUpdating(false)
    }
  }

  const backLink = props.admin ? '/admin/tickets' : '/tickets'

  return (
    <>
      <SectionPageLayout>
        <SectionPageLayout.Breadcrumb>
          <Link
            to={backLink}
            className='text-muted-foreground hover:text-foreground text-sm'
          >
            {t('Back to tickets')}
          </Link>
        </SectionPageLayout.Breadcrumb>
        <SectionPageLayout.Title>
          {ticket?.subject ?? t('Support ticket')}
        </SectionPageLayout.Title>
        <SectionPageLayout.Actions>
          {ticket && !props.admin && (
            <Button
              variant={ticket.status === 'closed' ? 'default' : 'outline'}
              disabled={updating}
              onClick={() =>
                setStatusToConfirm(
                  ticket.status === 'closed' ? 'open' : 'closed'
                )
              }
            >
              {ticket.status === 'closed'
                ? t('Reopen ticket')
                : t('Close ticket')}
            </Button>
          )}
        </SectionPageLayout.Actions>
        <SectionPageLayout.Content>
          {ticketQuery.isLoading && (
            <div
              className='mx-auto flex w-full max-w-5xl flex-col gap-4'
              role='status'
              aria-label={t('Loading...')}
            >
              <Skeleton className='h-24 w-full' />
              <Skeleton className='h-64 w-full' />
            </div>
          )}
          {!ticketQuery.isLoading &&
            (ticketQuery.isError || !detail || !ticket) && (
              <div className='mx-auto w-full max-w-5xl' role='alert'>
                <ErrorState
                  title={t('Unable to load ticket')}
                  description={getServerErrorMessage(
                    ticketQuery.error,
                    t(
                      'The ticket may have been removed or you may not have access.'
                    )
                  )}
                  onRetry={() => void ticketQuery.refetch()}
                />
              </div>
            )}
          {!ticketQuery.isLoading &&
            !ticketQuery.isError &&
            detail &&
            ticket && (
              <div className='mx-auto flex h-full w-full max-w-5xl flex-col gap-4 overflow-y-auto pb-1'>
                <ArcoCard
                  title={t('Ticket details')}
                  size='sm'
                  bodyClassName='gap-4'
                >
                  <dl className='grid gap-4 sm:grid-cols-2 lg:grid-cols-4'>
                    <div className='flex flex-col gap-1'>
                      <dt className='text-muted-foreground text-xs'>
                        {t('Ticket ID')}
                      </dt>
                      <dd className='text-sm font-medium'>#{ticket.id}</dd>
                    </div>
                    <div className='flex flex-col gap-1'>
                      <dt className='text-muted-foreground text-xs'>
                        {t('Status')}
                      </dt>
                      <dd>
                        <ArcoTag
                          tone={getSupportTicketStatusTone(ticket.status)}
                        >
                          {t(SUPPORT_TICKET_STATUS_LABELS[ticket.status])}
                        </ArcoTag>
                      </dd>
                    </div>
                    <div className='flex flex-col gap-1'>
                      <dt className='text-muted-foreground text-xs'>
                        {t('Category')}
                      </dt>
                      <dd className='text-sm'>
                        {t(SUPPORT_TICKET_CATEGORY_LABELS[ticket.category])}
                      </dd>
                    </div>
                    <div className='flex flex-col gap-1'>
                      <dt className='text-muted-foreground text-xs'>
                        {t('Priority')}
                      </dt>
                      <dd>
                        <ArcoTag
                          tone={getSupportTicketPriorityTone(ticket.priority)}
                        >
                          {t(SUPPORT_TICKET_PRIORITY_LABELS[ticket.priority])}
                        </ArcoTag>
                      </dd>
                    </div>
                    <div className='flex flex-col gap-1'>
                      <dt className='text-muted-foreground text-xs'>
                        {t('Created')}
                      </dt>
                      <dd className='text-sm'>
                        {formatSupportTicketTime(
                          ticket.created_at,
                          i18n.resolvedLanguage
                        )}
                      </dd>
                    </div>
                    {props.admin && (
                      <div className='flex flex-col gap-1'>
                        <dt className='text-muted-foreground text-xs'>
                          {t('Customer')}
                        </dt>
                        <dd className='text-sm'>{detail.username}</dd>
                      </div>
                    )}
                    {props.admin && !canOperate && (
                      <div className='flex flex-col gap-1'>
                        <dt className='text-muted-foreground text-xs'>
                          {t('Assignee')}
                        </dt>
                        <dd className='text-sm'>
                          {detail.assignee_name || t('Unassigned')}
                        </dd>
                      </div>
                    )}
                  </dl>
                  {props.admin && canOperate && (
                    <div className='border-border grid gap-5 border-t pt-4 lg:grid-cols-3'>
                      <FieldSet>
                        <FieldLegend variant='label' id='ticket-admin-status'>
                          {t('Status')}
                        </FieldLegend>
                        <ToggleGroup
                          aria-labelledby='ticket-admin-status'
                          className='w-full flex-wrap'
                          spacing={1}
                          value={[ticket.status]}
                          disabled={updating}
                          onValueChange={(values) => {
                            const nextStatus = values[0]
                            if (
                              SUPPORT_TICKET_STATUSES.includes(
                                nextStatus as SupportTicketStatus
                              ) &&
                              nextStatus !== ticket.status
                            ) {
                              void updateTicket({
                                status: nextStatus as SupportTicketStatus,
                              })
                            }
                          }}
                        >
                          {SUPPORT_TICKET_STATUSES.map((value) => (
                            <ToggleGroupItem
                              key={value}
                              value={value}
                              variant='outline'
                            >
                              {t(SUPPORT_TICKET_STATUS_LABELS[value])}
                            </ToggleGroupItem>
                          ))}
                        </ToggleGroup>
                      </FieldSet>
                      <FieldSet>
                        <FieldLegend variant='label' id='ticket-admin-priority'>
                          {t('Priority')}
                        </FieldLegend>
                        <ToggleGroup
                          aria-labelledby='ticket-admin-priority'
                          className='w-full flex-wrap'
                          spacing={1}
                          value={[ticket.priority]}
                          disabled={updating}
                          onValueChange={(values) => {
                            const nextPriority = values[0]
                            if (
                              SUPPORT_TICKET_PRIORITIES.includes(
                                nextPriority as SupportTicketPriority
                              ) &&
                              nextPriority !== ticket.priority
                            ) {
                              void updateTicket({
                                priority: nextPriority as SupportTicketPriority,
                              })
                            }
                          }}
                        >
                          {SUPPORT_TICKET_PRIORITIES.map((value) => (
                            <ToggleGroupItem
                              key={value}
                              value={value}
                              variant='outline'
                            >
                              {t(SUPPORT_TICKET_PRIORITY_LABELS[value])}
                            </ToggleGroupItem>
                          ))}
                        </ToggleGroup>
                      </FieldSet>
                      <Field>
                        <FieldLabel htmlFor='ticket-assignee'>
                          {t('Assignee')}
                        </FieldLabel>
                        <Select
                          items={[
                            { label: t('Unassigned'), value: '0' },
                            ...(assigneesQuery.data ?? []).map((assignee) => ({
                              label: assignee.username,
                              value: String(assignee.id),
                            })),
                          ]}
                          value={String(ticket.assignee_id ?? 0)}
                          disabled={updating}
                          onValueChange={(value) => {
                            if (
                              value !== null &&
                              Number(value) !== (ticket.assignee_id ?? 0)
                            ) {
                              void updateTicket({ assignee_id: Number(value) })
                            }
                          }}
                        >
                          <SelectTrigger
                            id='ticket-assignee'
                            className='w-full'
                          >
                            <SelectValue placeholder={t('Unassigned')} />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectGroup>
                              <SelectItem value='0'>
                                {t('Unassigned')}
                              </SelectItem>
                              {(assigneesQuery.data ?? []).map((assignee) => (
                                <SelectItem
                                  key={assignee.id}
                                  value={String(assignee.id)}
                                >
                                  {assignee.username}
                                </SelectItem>
                              ))}
                            </SelectGroup>
                          </SelectContent>
                        </Select>
                      </Field>
                    </div>
                  )}
                </ArcoCard>
                {appeal && (
                  <Alert>
                    <AlertTitle>
                      {appeal.decision === 'approved' && t('Appeal approved')}
                      {appeal.decision === 'rejected' && t('Appeal rejected')}
                      {!appeal.decision && t('Account ban appeal')}
                    </AlertTitle>
                    <AlertDescription>
                      <p className='break-words whitespace-pre-wrap'>
                        {appeal.reason}
                      </p>
                      {appeal.decision_note && (
                        <p className='break-words whitespace-pre-wrap'>
                          {appeal.decision_note}
                        </p>
                      )}
                      {canOperate && appeal.active && !appeal.decision && (
                        <div className='mt-2 flex gap-2'>
                          <Button
                            onClick={() => {
                              setAppealNote('')
                              setAppealDecision('approved')
                            }}
                          >
                            {t('Approve appeal')}
                          </Button>
                          <Button
                            variant='outline'
                            onClick={() => {
                              setAppealNote('')
                              setAppealDecision('rejected')
                            }}
                          >
                            {t('Reject appeal')}
                          </Button>
                        </div>
                      )}
                    </AlertDescription>
                  </Alert>
                )}
                <TicketConversation
                  messages={detail.messages}
                  customerId={ticket.user_id}
                  admin={props.admin}
                  canReply={!props.admin || canOperate}
                  closed={ticket.status === 'closed'}
                  language={i18n.resolvedLanguage}
                  templates={templatesQuery.data}
                  sending={sending}
                  onSend={sendMessage}
                />
              </div>
            )}
        </SectionPageLayout.Content>
      </SectionPageLayout>
      <ConfirmDialog
        open={appealDecision !== null && !verification.isActive}
        onOpenChange={(open) => {
          if (!open) setAppealDecision(null)
        }}
        title={t(
          appealDecision === 'approved' ? 'Approve appeal' : 'Reject appeal'
        )}
        desc={t('Enter the decision note the user can see.')}
        isLoading={updating}
        disabled={!appealNote.trim()}
        handleConfirm={() => void decideAppeal()}
      >
        <Textarea
          aria-label={t('Decision note')}
          value={appealNote}
          maxLength={10000}
          onChange={(event) => setAppealNote(event.target.value)}
        />
      </ConfirmDialog>
      {props.admin && (
        <SecureVerificationDialog {...verification.dialogProps} />
      )}
      {!props.admin && (
        <ConfirmDialog
          open={statusToConfirm !== null}
          onOpenChange={(open) => {
            if (!open) setStatusToConfirm(null)
          }}
          title={t(
            statusToConfirm === 'closed' ? 'Close ticket?' : 'Reopen ticket?'
          )}
          desc={t(
            statusToConfirm === 'closed'
              ? 'Close this ticket after your issue has been addressed.'
              : 'Reopen this ticket to continue the conversation.'
          )}
          confirmText={t(
            statusToConfirm === 'closed' ? 'Close ticket' : 'Reopen ticket'
          )}
          isLoading={updating}
          handleConfirm={() => void updateCustomerStatus(statusToConfirm)}
        />
      )}
    </>
  )
}
