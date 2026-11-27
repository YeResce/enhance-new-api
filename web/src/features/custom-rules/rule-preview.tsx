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
import { useMutation } from '@tanstack/react-query'
import { memo, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'

import { previewCustomRules } from './api'
import { describeActions, useRuleLabels } from './labels'
import { isBooleanField, isNumericField } from './lib/rule-policy-schema'
import type { ConditionResult, FieldName, RuleDocument, Scope } from './types'

const UNAVAILABLE = 'unavailable'

function ConditionTrace(props: { result: ConditionResult }) {
  const { t } = useTranslation()
  const labels = useRuleLabels()
  const result = props.result
  let status = t('Not matched')
  if (!result.available) status = t('Data unavailable')
  else if (result.matched) status = t('Matched')
  const label = result.field
    ? labels.fields[result.field]
    : labels[result.kind === 'compare' ? 'all' : result.kind]
  return (
    <li className='space-y-1'>
      <span>
        {label}: {status}
      </span>
      {result.children && (
        <ul className='border-l pl-3'>
          {result.children.map((child) => (
            <ConditionTrace key={child.path} result={child} />
          ))}
        </ul>
      )}
    </li>
  )
}

/** Empty sample fields stay out of the facts so the server reports them as unavailable. */
function buildFacts(sample: Record<string, string>): Record<string, unknown> {
  const facts: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(sample)) {
    if (!value) continue
    if (isBooleanField(key as FieldName)) facts[key] = value === 'true'
    else if (isNumericField(key as FieldName)) facts[key] = Number(value)
    else facts[key] = value
  }
  return facts
}

interface Props {
  document: RuleDocument | null
  invalid: boolean
  onHighlight: (id: string) => void
}

export const RulePreview = memo(function RulePreview(props: Props) {
  const { t } = useTranslation()
  const labels = useRuleLabels()
  const [scope, setScope] = useState<Scope>('register')
  const [sample, setSample] = useState<Record<string, string>>({
    ip: '192.0.2.20',
    user_agent: 'Mozilla/5.0',
    email_domain: 'example.invalid',
  })
  const [eventId, setEventId] = useState('')
  const signature = useMemo(
    () =>
      JSON.stringify({
        policy: props.document?.policy,
        scope,
        sample,
        eventId,
      }),
    [props.document, scope, sample, eventId]
  )
  const [testedSignature, setTestedSignature] = useState('')
  const preview = useMutation({
    mutationFn: (target: { signature: string; document: RuleDocument }) =>
      previewCustomRules(
        target.document,
        scope,
        buildFacts(sample),
        eventId ? Number(eventId) : undefined
      ),
    onSuccess: (_result, target) => setTestedSignature(target.signature),
  })
  const fields = Object.entries(labels.fields) as [FieldName, string][]
  const updateSample = (field: FieldName, value: string) =>
    setSample((current) => ({ ...current, [field]: value }))
  return (
    <Card>
      <CardHeader>
        <CardTitle className='text-base'>{t('Test rules')}</CardTitle>
        <p className='text-muted-foreground text-xs'>
          {t(
            'Testing does not publish rules or perform actions. Empty fields remain unavailable.'
          )}
        </p>
      </CardHeader>
      <CardContent className='space-y-3'>
        <div>
          <Label htmlFor='preview-scope'>{t('Event')}</Label>
          <Select
            value={scope}
            onValueChange={(value) => {
              if (
                value === 'register' ||
                value === 'verification' ||
                value === 'oauth_register'
              ) {
                setScope(value)
              }
            }}
          >
            <SelectTrigger id='preview-scope'>
              <SelectValue>{labels.scopes[scope]}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {Object.entries(labels.scopes).map(([key, value]) => (
                <SelectItem key={key} value={key}>
                  {value}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div>
          <Label htmlFor='preview-event'>
            {t('Historical audit ID (optional)')}
          </Label>
          <Input
            id='preview-event'
            type='number'
            min={1}
            step={1}
            value={eventId}
            onChange={(event) => setEventId(event.target.value)}
          />
          <p className='text-muted-foreground text-xs'>
            {t(
              'Historical tests use stored metadata only. Missing historical facts are not inferred.'
            )}
          </p>
        </div>
        {!eventId && (
          <Collapsible>
            <CollapsibleTrigger className='text-sm font-medium'>
              {t('Simulation parameters')}
            </CollapsibleTrigger>
            <CollapsibleContent>
              <div className='grid gap-2 pt-2'>
                {fields.map(([field, label]) => {
                  let booleanLabel = t('Data unavailable')
                  if (sample[field] === 'true') booleanLabel = t('Yes')
                  else if (sample[field] === 'false') booleanLabel = t('No')
                  return (
                    <div key={field}>
                      <Label htmlFor={`sample-${field}`}>{label}</Label>
                      {isBooleanField(field) ? (
                        <Select
                          value={sample[field] || UNAVAILABLE}
                          onValueChange={(value) =>
                            updateSample(
                              field,
                              value === UNAVAILABLE ? '' : (value ?? '')
                            )
                          }
                        >
                          <SelectTrigger id={`sample-${field}`}>
                            <SelectValue>{booleanLabel}</SelectValue>
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value={UNAVAILABLE}>
                              {t('Data unavailable')}
                            </SelectItem>
                            <SelectItem value='true'>{t('Yes')}</SelectItem>
                            <SelectItem value='false'>{t('No')}</SelectItem>
                          </SelectContent>
                        </Select>
                      ) : (
                        <Input
                          id={`sample-${field}`}
                          value={sample[field] ?? ''}
                          type={isNumericField(field) ? 'number' : 'text'}
                          min={isNumericField(field) ? 0 : undefined}
                          step={isNumericField(field) ? 1 : undefined}
                          onChange={(event) =>
                            updateSample(field, event.target.value)
                          }
                        />
                      )}
                    </div>
                  )
                })}
              </div>
            </CollapsibleContent>
          </Collapsible>
        )}
        <Button
          disabled={props.invalid || !props.document || preview.isPending}
          onClick={() => {
            if (props.document) {
              preview.mutate({ signature, document: props.document })
            }
          }}
        >
          {t('Run test')}
        </Button>
        {preview.data && testedSignature === signature && (
          <div aria-live='polite' className='space-y-3'>
            <p className='text-sm'>
              {t('Matched risk points')}: {preview.data.added_score}
            </p>
            {preview.data.rules.length === 0 && (
              <p>{t('No active rules for this event.')}</p>
            )}
            {preview.data.rules.map((rule) => (
              <div
                key={rule.id}
                className='space-y-2 rounded border p-2 text-sm'
              >
                <p>
                  {rule.name}: {rule.matched ? t('Matched') : t('Not matched')}
                </p>
                <ul>
                  <ConditionTrace result={rule.condition} />
                </ul>
                {rule.matched && (
                  <>
                    <p>{describeActions(rule.actions, labels)}</p>
                    <Button
                      size='sm'
                      variant='outline'
                      onClick={() => props.onHighlight(rule.id)}
                    >
                      {t('Show matching blocks')}
                    </Button>
                  </>
                )}
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  )
})
