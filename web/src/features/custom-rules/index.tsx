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
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { lazy, Suspense, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/confirm-dialog'
import { ErrorState } from '@/components/error-state'
import { LoadingState } from '@/components/loading-state'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { FormNavigationGuard } from '@/features/system-settings/components/form-navigation-guard'
import { SettingsSection } from '@/features/system-settings/components/settings-section'

import { getCustomRules, saveCustomRules } from './api'
import { describeActions, describeCondition, useRuleLabels } from './labels'
import { RulePreview } from './rule-preview'
import type { RuleWorkspaceHandle } from './rule-workspace'
import { customRuleTemplate } from './templates'
import type { RuleDocument, RuleState, WorkspaceDraft } from './types'

const RuleWorkspace = lazy(async () => ({
  default: (await import('./rule-workspace')).RuleWorkspace,
}))
const queryKey = ['custom-rules']

export function CustomRules() {
  const query = useQuery({
    queryKey,
    queryFn: getCustomRules,
    staleTime: Infinity,
  })
  if (query.isPending) return <LoadingState />
  if (query.isError) return <ErrorState onRetry={() => void query.refetch()} />
  return (
    <CustomRuleEditor
      key={query.data.revision}
      initial={query.data}
      onReload={() => void query.refetch()}
    />
  )
}

function CustomRuleEditor(props: { initial: RuleState; onReload: () => void }) {
  const { t } = useTranslation()
  const labels = useRuleLabels()
  const client = useQueryClient()
  const [source, setSource] = useState(props.initial.document)
  const [draft, setDraft] = useState<WorkspaceDraft>({
    rules: source.policy.rules,
    layout: source.layout,
  })
  const [workspaceKey, setWorkspaceKey] = useState(0)
  const [enabled, setEnabled] = useState(source.policy.enabled)
  const [mode, setMode] = useState(source.policy.mode)
  const [dirty, setDirty] = useState(false)
  const [confirm, setConfirm] = useState<'publish' | 'reload' | null>(null)
  const workspace = useRef<RuleWorkspaceHandle>(null)
  const document: RuleDocument = {
    policy: { version: 1, enabled, mode, rules: draft.rules },
    layout: draft.layout,
  }
  const save = useMutation({
    mutationFn: () =>
      saveCustomRules(
        draft.error && !enabled
          ? {
              ...props.initial.document,
              policy: {
                ...props.initial.document.policy,
                enabled: false,
                mode,
              },
            }
          : document,
        props.initial.revision
      ),
    onSuccess: (state) => {
      setDirty(false)
      setConfirm(null)
      client.setQueryData(queryKey, state)
      toast.success(t('Custom rules saved'))
    },
  })
  const requestSave = () => {
    if (draft.error && enabled) return
    if (enabled && mode === 'enforce') setConfirm('publish')
    else save.mutate()
  }
  const addTemplate = (kind: 'device' | 'email' | 'script') => {
    if (draft.error) return
    const name = {
      device: t('Repeated device invitation check'),
      email: t('Block an email domain'),
      script: t('Verify script clients'),
    }[kind]
    const id = `rule_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`
    const next: RuleDocument = {
      ...document,
      policy: {
        ...document.policy,
        rules: [...draft.rules, customRuleTemplate(kind, id, name)],
      },
    }
    setSource(next)
    setDraft({ rules: next.policy.rules, layout: next.layout })
    setWorkspaceKey((current) => current + 1)
    setDirty(true)
  }
  return (
    <SettingsSection title={t('Custom rules')}>
      <FormNavigationGuard when={dirty} />
      <p className='text-muted-foreground text-sm'>
        {t(
          'Build rules with blocks. Existing registration protection stays active; custom rules can only add restrictions.'
        )}
      </p>
      {props.initial.load_error && (
        <p role='alert' className='text-destructive'>
          {t(
            'Stored rules are invalid. Requests are protected until a valid configuration is saved.'
          )}
        </p>
      )}
      <div className='flex flex-wrap items-center gap-3'>
        <Label htmlFor='custom-rules-enabled'>{t('Enable custom rules')}</Label>
        <Switch
          id='custom-rules-enabled'
          checked={enabled}
          disabled={save.isPending}
          onCheckedChange={(value) => {
            setEnabled(value)
            setDirty(true)
          }}
        />
        <Label htmlFor='custom-rules-mode'>{t('Mode')}</Label>
        <Select
          value={mode}
          disabled={save.isPending}
          onValueChange={(value) => {
            if (value === 'monitor' || value === 'enforce') {
              setMode(value)
              setDirty(true)
            }
          }}
        >
          <SelectTrigger id='custom-rules-mode' className='w-44'>
            <SelectValue>
              {mode === 'monitor' ? t('Observe only') : t('Enforce rules')}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value='monitor'>{t('Observe only')}</SelectItem>
            <SelectItem value='enforce'>{t('Enforce rules')}</SelectItem>
          </SelectContent>
        </Select>
        <Button
          disabled={
            (Boolean(draft.error) && enabled) || save.isPending || !dirty
          }
          onClick={requestSave}
        >
          {t('Save Changes')}
        </Button>
        <Button
          variant='outline'
          disabled={save.isPending}
          onClick={() => {
            if (dirty) setConfirm('reload')
            else props.onReload()
          }}
        >
          {t('Reload')}
        </Button>
      </div>
      <p className='text-muted-foreground text-xs'>
        {mode === 'monitor'
          ? t('Observation records matches without executing custom actions.')
          : t('Enforcement applies matching actions to new requests.')}
      </p>
      <div className='flex flex-wrap items-center gap-2'>
        <span className='text-sm'>{t('Start from a template')}:</span>
        <Button
          size='sm'
          variant='outline'
          disabled={
            save.isPending || Boolean(draft.error) || draft.rules.length >= 50
          }
          onClick={() => addTemplate('device')}
        >
          {t('Repeated device invitation check')}
        </Button>
        <Button
          size='sm'
          variant='outline'
          disabled={
            save.isPending || Boolean(draft.error) || draft.rules.length >= 50
          }
          onClick={() => addTemplate('email')}
        >
          {t('Block an email domain')}
        </Button>
        <Button
          size='sm'
          variant='outline'
          disabled={
            save.isPending || Boolean(draft.error) || draft.rules.length >= 50
          }
          onClick={() => addTemplate('script')}
        >
          {t('Verify script clients')}
        </Button>
      </div>
      {draft.error && (
        <p role='alert' className='text-destructive text-sm'>
          {draft.error}
        </p>
      )}
      <div className='grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1fr)_320px]'>
        <div className='min-w-0 space-y-3' inert={save.isPending}>
          <Suspense fallback={<LoadingState />}>
            <RuleWorkspace
              key={workspaceKey}
              ref={workspace}
              initialDocument={source}
              onChange={(value) => {
                setDraft(value)
                setDirty(true)
              }}
            />
          </Suspense>
          <div className='space-y-2'>
            {draft.rules.map((rule) => (
              <div key={rule.id} className='rounded border p-3 text-sm'>
                <p className='font-medium'>
                  {rule.name} · {labels.scopes[rule.scope]} ·{' '}
                  {rule.enabled ? t('Enabled') : t('Disabled')}
                </p>
                <p>{describeCondition(rule.when, labels)}</p>
                <p>→ {describeActions(rule.actions, labels)}</p>
              </div>
            ))}
          </div>
        </div>
        <RulePreview
          key={workspaceKey}
          document={document}
          invalid={Boolean(draft.error)}
          onHighlight={(id) => workspace.current?.highlight(id)}
        />
      </div>
      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={
          confirm === 'reload'
            ? t('Discard unsaved rule changes?')
            : t('Enforce these custom rules?')
        }
        desc={
          confirm === 'reload'
            ? t('Reloading replaces your unsaved blocks with the saved rules.')
            : t(
                'These rules will affect new registrations and verification requests. Test them in observation mode first.'
              )
        }
        destructive
        isLoading={save.isPending}
        handleConfirm={() => {
          if (confirm === 'publish') save.mutate()
          else {
            setDirty(false)
            setConfirm(null)
            setSource(props.initial.document)
            setDraft({
              rules: props.initial.document.policy.rules,
              layout: props.initial.document.layout,
            })
            setEnabled(props.initial.document.policy.enabled)
            setMode(props.initial.document.policy.mode)
            setWorkspaceKey((current) => current + 1)
            props.onReload()
          }
        }}
      />
    </SettingsSection>
  )
}
