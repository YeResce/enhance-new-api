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
import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { ArcoCard } from '@/components/arco'
import { ConfirmDialog } from '@/components/confirm-dialog'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { handleServerError } from '@/lib/handle-server-error'
import {
  createServerError,
  requireServerSuccess,
} from '@/lib/server-error-message'

import {
  createSupportTicketReplyTemplate,
  deleteSupportTicketReplyTemplate,
  getSupportTicketReplyTemplates,
  updateSupportTicketReplyTemplate,
} from '../api'
import type { SupportTicketReplyTemplate } from '../types'

type ReplyTemplatesDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function ReplyTemplatesDialog(props: ReplyTemplatesDialogProps) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const [editing, setEditing] = useState<SupportTicketReplyTemplate | null>(
    null
  )
  const [deleteTarget, setDeleteTarget] =
    useState<SupportTicketReplyTemplate | null>(null)
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)
  let saveButtonLabel = t('Create')
  if (editing) saveButtonLabel = t('Save changes')
  if (saving) saveButtonLabel = t('Saving...')
  const canSave = title.trim().length > 0 && body.trim().length > 0
  const templatesQuery = useQuery({
    queryKey: ['support-ticket-reply-templates'],
    enabled: props.open,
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

  function startNewTemplate() {
    setEditing(null)
    setTitle('')
    setBody('')
  }

  function startEditing(template: SupportTicketReplyTemplate) {
    setEditing(template)
    setTitle(template.title)
    setBody(template.body)
  }

  function handleOpenChange(open: boolean) {
    if (!open) {
      startNewTemplate()
      setDeleteTarget(null)
    }
    props.onOpenChange(open)
  }

  async function saveTemplate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!title.trim() || !body.trim()) return

    setSaving(true)
    try {
      const request = { title: title.trim(), body: body.trim() }
      const response = editing
        ? await updateSupportTicketReplyTemplate(editing.id, request)
        : await createSupportTicketReplyTemplate(request)
      requireServerSuccess(response)
      await queryClient.invalidateQueries({
        queryKey: ['support-ticket-reply-templates'],
      })
      toast.success(t(editing ? 'Quick reply updated' : 'Quick reply created'))
      startNewTemplate()
    } catch (error) {
      handleServerError(error, t('Failed to save quick reply'))
    } finally {
      setSaving(false)
    }
  }

  async function deleteTemplate() {
    if (!deleteTarget) return

    setDeleting(true)
    try {
      requireServerSuccess(
        await deleteSupportTicketReplyTemplate(deleteTarget.id)
      )
      await queryClient.invalidateQueries({
        queryKey: ['support-ticket-reply-templates'],
      })
      if (editing?.id === deleteTarget.id) startNewTemplate()
      toast.success(t('Quick reply deleted'))
      setDeleteTarget(null)
    } catch (error) {
      handleServerError(error, t('Failed to delete quick reply'))
    } finally {
      setDeleting(false)
    }
  }

  return (
    <>
      <Dialog open={props.open} onOpenChange={handleOpenChange}>
        <DialogContent className='max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-3xl'>
          <DialogHeader>
            <DialogTitle>{t('Quick replies')}</DialogTitle>
            <DialogDescription>
              {t('Manage reply templates shared with other administrators.')}
            </DialogDescription>
          </DialogHeader>
          <div className='grid gap-5 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]'>
            <form className='flex flex-col gap-4' onSubmit={saveTemplate}>
              <h3 className='text-sm font-semibold'>
                {editing ? t('Edit quick reply') : t('New quick reply')}
              </h3>
              <FieldGroup className='gap-4'>
                <Field>
                  <FieldLabel htmlFor='ticket-template-title'>
                    {t('Title')}
                  </FieldLabel>
                  <Input
                    id='ticket-template-title'
                    maxLength={80}
                    required
                    value={title}
                    onChange={(event) => setTitle(event.target.value)}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor='ticket-template-body'>
                    {t('Reply text')}
                  </FieldLabel>
                  <Textarea
                    id='ticket-template-body'
                    maxLength={2000}
                    minLength={1}
                    required
                    rows={5}
                    value={body}
                    onChange={(event) => setBody(event.target.value)}
                  />
                </Field>
              </FieldGroup>
              <DialogFooter className='mx-0 mb-0 border-0 bg-transparent p-0 sm:justify-start'>
                {editing && (
                  <Button
                    type='button'
                    variant='outline'
                    disabled={saving}
                    onClick={startNewTemplate}
                  >
                    {t('Cancel')}
                  </Button>
                )}
                <Button type='submit' disabled={saving || !canSave}>
                  {saveButtonLabel}
                </Button>
              </DialogFooter>
            </form>
            <div className='flex min-w-0 flex-col gap-3'>
              <h3 className='text-sm font-semibold'>{t('Saved replies')}</h3>
              {templatesQuery.isError && (
                <Alert variant='destructive' role='alert'>
                  <AlertTitle>{t('Unable to load quick replies')}</AlertTitle>
                  <AlertDescription>
                    <Button
                      size='sm'
                      variant='outline'
                      onClick={() => void templatesQuery.refetch()}
                    >
                      {t('Retry')}
                    </Button>
                  </AlertDescription>
                </Alert>
              )}
              {!templatesQuery.isError && templatesQuery.isLoading && (
                <p className='text-muted-foreground text-sm' role='status'>
                  {t('Loading quick replies...')}
                </p>
              )}
              {!templatesQuery.isError &&
                !templatesQuery.isLoading &&
                templatesQuery.data?.map((template) => (
                  <ArcoCard
                    key={template.id}
                    title={template.title}
                    size='sm'
                    bodyClassName='gap-3'
                  >
                    <p className='text-muted-foreground line-clamp-3 text-xs whitespace-pre-wrap'>
                      {template.body}
                    </p>
                    <div className='flex justify-end gap-2'>
                      <Button
                        size='sm'
                        variant='outline'
                        onClick={() => startEditing(template)}
                      >
                        {t('Edit')}
                      </Button>
                      <Button
                        size='sm'
                        variant='destructive'
                        onClick={() => setDeleteTarget(template)}
                      >
                        {t('Delete')}
                      </Button>
                    </div>
                  </ArcoCard>
                ))}
              {!templatesQuery.isError &&
                !templatesQuery.isLoading &&
                templatesQuery.data?.length === 0 && (
                  <p className='text-muted-foreground text-sm'>
                    {t('No quick replies saved yet.')}
                  </p>
                )}
            </div>
          </div>
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null)
        }}
        title={t('Delete quick reply?')}
        desc={t('This shared reply template will be deleted.')}
        confirmText={t('Delete')}
        destructive
        isLoading={deleting}
        handleConfirm={() => void deleteTemplate()}
      />
    </>
  )
}
