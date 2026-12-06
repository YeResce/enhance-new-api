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
import { useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { handleServerError } from '@/lib/handle-server-error'
import { requireServerSuccess } from '@/lib/server-error-message'

import { createSupportTicket } from '../api'
import {
  SUPPORT_TICKET_CATEGORY_LABELS,
  SUPPORT_TICKET_PRIORITY_LABELS,
} from '../constants'
import {
  SUPPORT_TICKET_CATEGORIES,
  SUPPORT_TICKET_PRIORITIES,
  type SupportTicketCategory,
  type SupportTicketPriority,
} from '../types'

type CreateTicketDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  appeal?: {
    submit: (subject: string, body: string) => Promise<void>
  }
}

export function CreateTicketDialog(props: CreateTicketDialogProps) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const [subject, setSubject] = useState('')
  const [body, setBody] = useState('')
  const [category, setCategory] = useState<SupportTicketCategory>('account')
  const [priority, setPriority] = useState<SupportTicketPriority>('normal')
  const [submitting, setSubmitting] = useState(false)
  const canSubmit = subject.trim().length > 0 && body.trim().length > 0

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!subject.trim() || !body.trim()) return

    setSubmitting(true)
    try {
      if (props.appeal) {
        await props.appeal.submit(subject.trim(), body.trim())
      } else {
        requireServerSuccess(
          await createSupportTicket({
            subject: subject.trim(),
            category,
            priority,
            body: body.trim(),
          })
        )
      }
      await queryClient.invalidateQueries({
        queryKey: ['support-tickets'],
      })
      toast.success(t('Ticket created'))
      setSubject('')
      setBody('')
      setCategory('account')
      setPriority('normal')
      props.onOpenChange(false)
    } catch (error) {
      handleServerError(error, t('Failed to create ticket'))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className='max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-2xl'>
        <DialogHeader>
          <DialogTitle>
            {t(props.appeal ? 'Appeal account ban' : 'Create a support ticket')}
          </DialogTitle>
          <DialogDescription>
            {t('Describe the issue and the support team will follow up here.')}
          </DialogDescription>
        </DialogHeader>
        <form className='flex flex-col gap-5' onSubmit={handleSubmit}>
          <FieldGroup className='gap-4'>
            <Field>
              <FieldLabel htmlFor='support-ticket-subject'>
                {t('Subject')}
              </FieldLabel>
              <Input
                id='support-ticket-subject'
                autoFocus
                maxLength={200}
                required
                value={subject}
                onChange={(event) => setSubject(event.target.value)}
              />
            </Field>
            {!props.appeal && (
              <FieldSet>
                <FieldLegend variant='label' id='support-ticket-category-label'>
                  {t('Category')}
                </FieldLegend>
                <ToggleGroup
                  aria-labelledby='support-ticket-category-label'
                  className='w-full flex-wrap'
                  spacing={1}
                  value={[category]}
                  onValueChange={(values) => {
                    const nextCategory = values[0]
                    if (
                      SUPPORT_TICKET_CATEGORIES.includes(
                        nextCategory as SupportTicketCategory
                      )
                    ) {
                      setCategory(nextCategory as SupportTicketCategory)
                    }
                  }}
                >
                  {SUPPORT_TICKET_CATEGORIES.map((value) => (
                    <ToggleGroupItem
                      key={value}
                      value={value}
                      variant='outline'
                    >
                      {t(SUPPORT_TICKET_CATEGORY_LABELS[value])}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
              </FieldSet>
            )}
            {!props.appeal && (
              <FieldSet>
                <FieldLegend variant='label' id='support-ticket-priority-label'>
                  {t('Priority')}
                </FieldLegend>
                <FieldDescription>
                  {t('Choose the priority that best describes your request.')}
                </FieldDescription>
                <ToggleGroup
                  aria-labelledby='support-ticket-priority-label'
                  className='w-full flex-wrap'
                  spacing={1}
                  value={[priority]}
                  onValueChange={(values) => {
                    const nextPriority = values[0]
                    if (
                      SUPPORT_TICKET_PRIORITIES.includes(
                        nextPriority as SupportTicketPriority
                      )
                    ) {
                      setPriority(nextPriority as SupportTicketPriority)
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
            )}
            <Field>
              <FieldLabel htmlFor='support-ticket-description'>
                {t('Description')}
              </FieldLabel>
              <Textarea
                id='support-ticket-description'
                maxLength={10000}
                minLength={1}
                required
                rows={6}
                value={body}
                onChange={(event) => setBody(event.target.value)}
              />
              <FieldDescription className='text-right tabular-nums'>
                {body.length} / 10000
              </FieldDescription>
            </Field>
          </FieldGroup>
          <DialogFooter>
            <Button
              type='button'
              variant='outline'
              disabled={submitting}
              onClick={() => props.onOpenChange(false)}
            >
              {t('Cancel')}
            </Button>
            <Button type='submit' disabled={submitting || !canSubmit}>
              {submitting ? t('Creating...') : t('Create ticket')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
