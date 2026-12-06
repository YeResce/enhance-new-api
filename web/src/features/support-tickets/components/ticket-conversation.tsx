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
import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'

import { ArcoCard, ArcoTag } from '@/components/arco'
import { Button } from '@/components/ui/button'
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from '@/components/ui/field'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'

import { formatSupportTicketTime } from '../lib/format'
import type { SupportTicketReplyTemplate, SupportTicketMessage } from '../types'

type TicketConversationProps = {
  messages: SupportTicketMessage[]
  customerId: number
  admin: boolean
  canReply: boolean
  closed: boolean
  language: string | undefined
  templates?: SupportTicketReplyTemplate[]
  sending: boolean
  onSend: (body: string, internal: boolean) => Promise<boolean>
}

export function TicketConversation(props: TicketConversationProps) {
  const { t } = useTranslation()
  const [body, setBody] = useState('')
  const [visibility, setVisibility] = useState<'public' | 'internal'>('public')
  const [selectedTemplate, setSelectedTemplate] = useState<string | null>(null)
  const templateItems = [
    { label: t('Choose a quick reply'), value: null },
    ...(props.templates ?? []).map((template) => ({
      label: template.title,
      value: String(template.id),
    })),
  ]
  let submitLabel = t('Send reply')
  if (props.sending) {
    submitLabel = t('Sending...')
  } else if (visibility === 'internal') {
    submitLabel = t('Add internal note')
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!body.trim()) return
    const sent = await props.onSend(body.trim(), visibility === 'internal')
    if (sent) {
      setBody('')
      setSelectedTemplate(null)
      // Never leave the composer in note mode: the next message is public
      // unless the administrator explicitly switches back to an internal note.
      if (visibility === 'internal') setVisibility('public')
    }
  }

  return (
    <div className='flex min-h-0 flex-col gap-4'>
      <ArcoCard
        title={t('Conversation')}
        description={t('{{count}} messages', {
          count: props.messages.length,
        })}
        bodyClassName='gap-3'
      >
        {props.messages.length === 0 ? (
          <p className='text-muted-foreground text-sm'>
            {t('No replies yet.')}
          </p>
        ) : (
          <div
            className='flex flex-col gap-3'
            role='log'
            aria-live='polite'
            aria-relevant='additions text'
            aria-label={t('Ticket conversation')}
          >
            {props.messages.map((message) => {
              const internal = message.visibility === 'internal'
              let authorLabel = t('Support team')
              if (message.author_id === props.customerId) {
                authorLabel = props.admin ? t('Customer') : t('You')
              }
              return (
                <article
                  key={message.id}
                  aria-label={internal ? t('Internal note') : t('Public reply')}
                >
                  <ArcoCard
                    size='sm'
                    className={
                      internal
                        ? 'border-warning/50 bg-warning/5'
                        : 'bg-background'
                    }
                    title={authorLabel}
                    extra={
                      <div className='flex items-center gap-2'>
                        {internal && (
                          <ArcoTag tone='gold'>{t('Internal note')}</ArcoTag>
                        )}
                        <time
                          className='text-muted-foreground text-xs'
                          dateTime={new Date(
                            message.created_at * 1000
                          ).toISOString()}
                        >
                          {formatSupportTicketTime(
                            message.created_at,
                            props.language
                          )}
                        </time>
                      </div>
                    }
                  >
                    <p className='text-sm leading-6 break-words whitespace-pre-wrap'>
                      {message.body}
                    </p>
                  </ArcoCard>
                </article>
              )
            })}
          </div>
        )}
      </ArcoCard>

      {props.canReply && (
        <ArcoCard
          title={props.admin ? t('Reply to ticket') : t('Add a reply')}
          description={
            props.closed && !props.admin
              ? t(
                  'This ticket is closed. Reopen it to continue the conversation.'
                )
              : undefined
          }
        >
          <form className='flex flex-col gap-4' onSubmit={handleSubmit}>
            {props.admin && (
              <FieldSet>
                <FieldLegend variant='label' id='ticket-reply-visibility-label'>
                  {t('Message visibility')}
                </FieldLegend>
                <ToggleGroup
                  aria-labelledby='ticket-reply-visibility-label'
                  className='w-full flex-wrap'
                  spacing={1}
                  value={[visibility]}
                  onValueChange={(values) => {
                    const nextVisibility = values[0]
                    if (
                      nextVisibility === 'public' ||
                      nextVisibility === 'internal'
                    ) {
                      setVisibility(nextVisibility)
                    }
                  }}
                >
                  <ToggleGroupItem value='public' variant='outline'>
                    {t('Public reply')}
                  </ToggleGroupItem>
                  <ToggleGroupItem value='internal' variant='outline'>
                    {t('Internal note')}
                  </ToggleGroupItem>
                </ToggleGroup>
                {visibility === 'internal' && (
                  <FieldDescription role='note'>
                    {t('Only administrators can see internal notes.')}
                  </FieldDescription>
                )}
              </FieldSet>
            )}
            {props.admin && (props.templates?.length ?? 0) > 0 && (
              <Field>
                <FieldLabel htmlFor='ticket-quick-reply'>
                  {t('Quick reply')}
                </FieldLabel>
                <Select
                  items={templateItems}
                  value={selectedTemplate}
                  onValueChange={(value) => {
                    setSelectedTemplate(value)
                    const template = props.templates?.find(
                      (item) => String(item.id) === value
                    )
                    if (template) setBody(template.body)
                  }}
                >
                  <SelectTrigger
                    id='ticket-quick-reply'
                    className='w-full sm:max-w-sm'
                  >
                    <SelectValue placeholder={t('Choose a quick reply')} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {templateItems.map((item) => (
                        <SelectItem
                          key={item.value ?? 'none'}
                          value={item.value}
                        >
                          {item.label}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
            )}
            <FieldGroup className='gap-2'>
              <Field>
                <FieldLabel htmlFor='ticket-message'>
                  {visibility === 'internal'
                    ? t('Internal note')
                    : t('Message')}
                </FieldLabel>
                <Textarea
                  id='ticket-message'
                  maxLength={10000}
                  minLength={1}
                  required
                  rows={5}
                  disabled={props.closed && !props.admin}
                  value={body}
                  onChange={(event) => setBody(event.target.value)}
                />
                <FieldDescription className='text-right tabular-nums'>
                  {body.length} / 10000
                </FieldDescription>
              </Field>
            </FieldGroup>
            <div className='flex justify-end'>
              <Button
                type='submit'
                disabled={
                  props.sending ||
                  (props.closed && !props.admin) ||
                  body.trim().length === 0
                }
              >
                {submitLabel}
              </Button>
            </div>
          </form>
        </ArcoCard>
      )}
    </div>
  )
}
