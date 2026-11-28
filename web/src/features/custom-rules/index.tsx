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
import { Code2, Eye } from 'lucide-react'
import { lazy, Suspense, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/confirm-dialog'
import { ErrorState } from '@/components/error-state'
import { LoadingState } from '@/components/loading-state'
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
} from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { FormDirtyIndicator } from '@/features/system-settings/components/form-dirty-indicator'
import { FormNavigationGuard } from '@/features/system-settings/components/form-navigation-guard'
import { SettingsPageFormActions } from '@/features/system-settings/components/settings-page-context'
import { SettingsSection } from '@/features/system-settings/components/settings-section'
import {
  handleServerError,
  markServerErrorHandled,
} from '@/lib/handle-server-error'
import { getServerErrorStatus } from '@/lib/server-error-message'

import { getCustomRules, saveCustomRules } from './api'
import {
  formatRulePolicy,
  parseRulePolicy,
  RULE_POLICY_LIMITS,
  type RulePolicy,
} from './lib/rule-policy-schema'
import { RuleCodePanel } from './rule-code-panel'
import { RulePolicyControls } from './rule-policy-controls'
import { RulePreview } from './rule-preview'
import { RuleSummaryList } from './rule-summary-list'
import type { RuleWorkspaceHandle } from './rule-workspace'
import { customRuleTemplate } from './templates'
import type { Rule, RuleDocument, RuleState, WorkspaceDraft } from './types'

const RuleWorkspace = lazy(async () => ({
  default: (await import('./rule-workspace')).RuleWorkspace,
}))
const queryKey = ['custom-rules']

type EditorMode = 'blocks' | 'code'
type Confirmation = 'publish' | 'reload' | 'disable-only' | 'apply-code'
interface SaveTarget {
  document: RuleDocument
  discardDraft: boolean
}

const TEMPLATE_NAMES = {
  device: 'Repeated device invitation check',
  email: 'Block an email domain',
  script: 'Verify script clients',
} as const

function draftOf(document: RuleDocument): WorkspaceDraft {
  return {
    rules: document.policy.rules,
    layout: document.layout,
    canUndo: false,
    canRedo: false,
  }
}

/** Positions of rules that still exist; the server rejects unknown rule ids. */
function layoutFor(rules: Rule[], layout: RuleDocument['layout']) {
  return Object.fromEntries(
    rules
      .filter((rule) => layout[rule.id])
      .map((rule) => [rule.id, layout[rule.id]])
  )
}

export function CustomRules() {
  const query = useQuery({
    queryKey,
    queryFn: getCustomRules,
    staleTime: Infinity,
  })
  if (query.isPending) return <LoadingState />
  // A failed reload keeps the loaded rules and the unsaved draft on screen.
  if (!query.data) return <ErrorState onRetry={() => void query.refetch()} />
  return (
    <CustomRuleEditor
      initial={query.data}
      onReload={() => void query.refetch()}
    />
  )
}

function CustomRuleEditor(props: { initial: RuleState; onReload: () => void }) {
  const { t } = useTranslation()
  const client = useQueryClient()
  const workspace = useRef<RuleWorkspaceHandle>(null)
  const [source, setSource] = useState(props.initial.document)
  const [draft, setDraft] = useState<WorkspaceDraft>(() =>
    draftOf(props.initial.document)
  )
  const [workspaceKey, setWorkspaceKey] = useState(0)
  const [enabled, setEnabled] = useState(props.initial.document.policy.enabled)
  const [mode, setMode] = useState(props.initial.document.policy.mode)
  const [editorMode, setEditorMode] = useState<EditorMode>('blocks')
  // Text typed in code mode, and the text that was shown when it was opened.
  const [code, setCode] = useState('')
  const [codeBaseline, setCodeBaseline] = useState('')
  const [workspaceReady, setWorkspaceReady] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [conflict, setConflict] = useState(false)
  const [confirm, setConfirm] = useState<Confirmation | null>(null)

  const blocksPolicy = useMemo<RulePolicy | null>(
    () =>
      draft.error ? null : { version: 1, enabled, mode, rules: draft.rules },
    [draft, enabled, mode]
  )
  const codeResult = useMemo(
    () => (editorMode === 'code' ? parseRulePolicy(code) : null),
    [editorMode, code]
  )
  const codePolicy =
    codeResult && 'policy' in codeResult ? codeResult.policy : null
  const codeIssue =
    codeResult && 'issue' in codeResult ? codeResult.issue : null

  // The policy that is saved and tested: the blocks in block mode, the code in
  // code mode. It is null while either of them cannot be saved.
  const policy = editorMode === 'code' ? codePolicy : blocksPolicy
  const document = useMemo<RuleDocument | null>(
    () =>
      policy ? { policy, layout: layoutFor(policy.rules, draft.layout) } : null,
    [policy, draft.layout]
  )
  const ruleCount = policy?.rules.length ?? 0

  const save = useMutation({
    mutationFn: (target: SaveTarget) =>
      saveCustomRules(target.document, props.initial.revision),
    onSuccess: (state, target) => {
      setDirty(false)
      setConflict(false)
      setConfirm(null)
      client.setQueryData(queryKey, state)
      if (editorMode === 'code') {
        const canonical = formatRulePolicy(state.document.policy)
        setCode(canonical)
        setCodeBaseline(canonical)
      } else if (
        target.discardDraft ||
        JSON.stringify(state.document.policy.rules) !==
          JSON.stringify(target.document.policy.rules)
      ) {
        // Show what is really stored: the draft was discarded or the server
        // normalized values such as unmasked subnets.
        setSource(state.document)
        setDraft(draftOf(state.document))
        setWorkspaceKey((current) => current + 1)
      }
      toast.success(
        t(
          target.discardDraft
            ? 'Custom rules turned off. Unsaved blocks were discarded.'
            : 'Custom rules saved'
        )
      )
    },
    onError: (error) => {
      if (getServerErrorStatus(error) === 409) {
        setConflict(true)
        markServerErrorHandled(error)
        return
      }
      handleServerError(error)
    },
  })

  const canSave = document !== null || (editorMode === 'blocks' && !enabled)
  const requestSave = () => {
    if (!document) {
      // Rules can still be switched off while the draft cannot be saved.
      if (editorMode === 'blocks' && !enabled) setConfirm('disable-only')
      return
    }
    if (document.policy.enabled && document.policy.mode === 'enforce') {
      setConfirm('publish')
      return
    }
    save.mutate({ document, discardDraft: false })
  }
  const requestReload = () => {
    if (dirty) setConfirm('reload')
    else props.onReload()
  }
  const resetToSaved = () => {
    const saved = props.initial.document
    setSource(saved)
    setDraft(draftOf(saved))
    setEnabled(saved.policy.enabled)
    setMode(saved.policy.mode)
    setEditorMode('blocks')
    setConflict(false)
    setDirty(false)
    setConfirm(null)
    setWorkspaceKey((current) => current + 1)
  }
  const showCode = () => {
    if (!blocksPolicy) return
    const text = formatRulePolicy(blocksPolicy)
    setCode(text)
    setCodeBaseline(text)
    setEditorMode('code')
  }
  const applyCode = () => {
    if (!codePolicy) return
    const next: RuleDocument = {
      policy: codePolicy,
      layout: layoutFor(codePolicy.rules, draft.layout),
    }
    setSource(next)
    setDraft(draftOf(next))
    setEnabled(codePolicy.enabled)
    setMode(codePolicy.mode)
    setEditorMode('blocks')
    setConfirm(null)
    setWorkspaceKey((current) => current + 1)
    if (code !== codeBaseline) setDirty(true)
  }
  const showBlocks = () => {
    if (code !== codeBaseline) setConfirm('apply-code')
    else applyCode()
  }
  const addTemplate = (kind: keyof typeof TEMPLATE_NAMES) => {
    const id = `rule_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`
    workspace.current?.addRule(
      customRuleTemplate(kind, id, t(TEMPLATE_NAMES[kind]))
    )
  }
  const locate = (id: string) => workspace.current?.highlight(id)

  const confirmCopy = {
    publish: {
      title: t('Enforce these custom rules?'),
      desc: t(
        'These rules will affect new registrations and verification requests. Test them in observation mode first.'
      ),
      confirmText: undefined,
    },
    reload: {
      title: t('Discard unsaved rule changes?'),
      desc: t('Reloading replaces your unsaved blocks with the saved rules.'),
      confirmText: undefined,
    },
    'disable-only': {
      title: t('Turn off custom rules without saving the draft?'),
      desc: t(
        'The saved rules are turned off and your unsaved blocks are discarded.'
      ),
      confirmText: undefined,
    },
    'apply-code': {
      title: t('Switch to blocks and replace the canvas?'),
      desc: t(
        'The blocks are rebuilt from the code. Unsaved block changes are replaced.'
      ),
      confirmText: t('Switch to Visual'),
    },
  }[confirm ?? 'reload']
  const templatesBlocked =
    save.isPending ||
    editorMode === 'code' ||
    !workspaceReady ||
    !blocksPolicy ||
    ruleCount >= RULE_POLICY_LIMITS.maxRules
  const controls =
    editorMode === 'code' && codePolicy ? codePolicy : { enabled, mode }

  return (
    <SettingsSection title={t('Custom rules')}>
      <FormNavigationGuard when={dirty} />
      <FormDirtyIndicator isDirty={dirty} />
      <SettingsPageFormActions
        onSave={requestSave}
        onReset={requestReload}
        isSaving={save.isPending}
        isSaveDisabled={!dirty || !canSave}
        resetLabel='Reload'
      />
      <p className='text-muted-foreground text-sm'>
        {t(
          'Build rules with blocks or JSON. Existing registration protection stays active; custom rules can only add restrictions.'
        )}
      </p>
      {props.initial.load_error && (
        <p role='alert' className='text-destructive'>
          {t(
            'Stored rules are invalid. Requests are protected until a valid configuration is saved.'
          )}
        </p>
      )}
      {conflict && (
        <Alert variant='destructive'>
          <AlertTitle>{t('Rules changed elsewhere')}</AlertTitle>
          <AlertDescription>
            {t(
              'Another administrator or node saved newer rules. Your blocks are kept. Reload to continue from the saved rules.'
            )}
          </AlertDescription>
          <AlertAction>
            <Button
              variant='outline'
              size='sm'
              disabled={save.isPending}
              onClick={() => setConfirm('reload')}
            >
              {t('Reload saved rules')}
            </Button>
          </AlertAction>
        </Alert>
      )}
      <RulePolicyControls
        enabled={controls.enabled}
        mode={controls.mode}
        disabled={save.isPending || editorMode === 'code'}
        onEnabledChange={(value) => {
          setEnabled(value)
          setDirty(true)
        }}
        onModeChange={(value) => {
          setMode(value)
          setDirty(true)
        }}
      />
      <div className='flex flex-wrap items-center gap-2'>
        <span className='text-sm'>{t('Start from a template')}:</span>
        {(Object.keys(TEMPLATE_NAMES) as (keyof typeof TEMPLATE_NAMES)[]).map(
          (kind) => (
            <Button
              key={kind}
              size='sm'
              variant='outline'
              disabled={templatesBlocked}
              onClick={() => addTemplate(kind)}
            >
              {t(TEMPLATE_NAMES[kind])}
            </Button>
          )
        )}
        <Button
          size='sm'
          variant='outline'
          className='ms-auto'
          disabled={
            save.isPending ||
            (editorMode === 'blocks' ? !blocksPolicy : !codePolicy)
          }
          onClick={editorMode === 'blocks' ? showCode : showBlocks}
        >
          {editorMode === 'blocks' ? (
            <Code2 data-icon='inline-start' />
          ) : (
            <Eye data-icon='inline-start' />
          )}
          {editorMode === 'blocks'
            ? t('Switch to JSON')
            : t('Switch to Visual')}
        </Button>
      </div>
      {editorMode === 'code' && (
        <p className='text-muted-foreground text-xs'>
          {t('Switch to visual mode to add rules or apply templates.')}
        </p>
      )}
      {draft.error && editorMode === 'blocks' && (
        <p role='alert' className='text-destructive text-sm'>
          {draft.error}
        </p>
      )}
      <div className='grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1fr)_320px]'>
        <div className='min-w-0 space-y-3' inert={save.isPending}>
          {editorMode === 'code' ? (
            <RuleCodePanel
              value={code}
              issue={codeIssue}
              disabled={save.isPending}
              onChange={(value) => {
                setCode(value)
                setDirty(true)
              }}
            />
          ) : (
            <>
              <Suspense fallback={<LoadingState />}>
                <RuleWorkspace
                  key={workspaceKey}
                  ref={workspace}
                  initialDocument={source}
                  onChange={(next) => {
                    setDraft(next)
                    setDirty(true)
                  }}
                  onReady={() => setWorkspaceReady(true)}
                />
              </Suspense>
              <RuleSummaryList
                rules={policy?.rules ?? []}
                onHighlight={locate}
              />
            </>
          )}
        </div>
        <RulePreview
          document={document}
          invalid={document === null}
          onHighlight={locate}
        />
      </div>
      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={confirmCopy.title}
        desc={confirmCopy.desc}
        confirmText={confirmCopy.confirmText}
        destructive
        isLoading={save.isPending}
        handleConfirm={() => {
          if (confirm === 'publish' && document) {
            save.mutate({ document, discardDraft: false })
          } else if (confirm === 'disable-only') {
            // Emergency switch: keep the saved rules but turn them off.
            const saved = props.initial.document
            save.mutate({
              document: {
                ...saved,
                policy: { ...saved.policy, enabled: false, mode },
              },
              discardDraft: true,
            })
          } else if (confirm === 'apply-code') {
            applyCode()
          } else {
            resetToSaved()
            props.onReload()
          }
        }}
      />
    </SettingsSection>
  )
}
