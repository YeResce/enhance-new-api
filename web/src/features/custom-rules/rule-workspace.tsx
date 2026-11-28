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
import * as Blockly from 'blockly/core'
import * as English from 'blockly/msg/en'
import * as French from 'blockly/msg/fr'
import * as Japanese from 'blockly/msg/ja'
import * as Russian from 'blockly/msg/ru'
import * as Vietnamese from 'blockly/msg/vi'
import * as Chinese from 'blockly/msg/zh-hans'
import * as TraditionalChinese from 'blockly/msg/zh-hant'
import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { useThemeColor } from '@/lib/theme-color'

import {
  appendRuleBlock,
  defineRuleBlocks,
  loadRuleWorkspace,
  nextRulePosition,
  readRuleWorkspace,
  ruleToolbox,
} from './blocks'
import { RULE_POLICY_LIMITS } from './lib/rule-policy-schema'
import type { Rule, RuleDocument, WorkspaceDraft } from './types'

export interface RuleWorkspaceHandle {
  highlight: (id: string) => void
  addRule: (rule: Rule) => void
}
interface Props {
  initialDocument: RuleDocument
  onChange: (draft: WorkspaceDraft) => void
  onReady?: () => void
}

/** 50 rules, each with an event block, up to 32 condition and 4 action blocks. */
const MAX_BLOCKS =
  RULE_POLICY_LIMITS.maxRules *
  (1 + RULE_POLICY_LIMITS.maxConditionNodes + RULE_POLICY_LIMITS.maxActions)
/** Typing in a block field reports an intermediate value on every keystroke. */
const FIELD_EDIT_DEBOUNCE_MS = 150
const HIGHLIGHT_MS = 1600
let themeSequence = 0

export const RuleWorkspace = forwardRef<RuleWorkspaceHandle, Props>(
  function RuleWorkspace(props, ref) {
    const { t, i18n } = useTranslation()
    const container = useRef<HTMLDivElement>(null)
    const workspace = useRef<Blockly.WorkspaceSvg | null>(null)
    const sync = useRef<() => void>(() => {})
    const latest = useRef(props)
    latest.current = props
    const transient = useRef<ReturnType<
      typeof Blockly.serialization.workspaces.save
    > | null>(null)
    const keyboardNavigation = useRef(false)
    const highlightTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
      undefined
    )
    const [history, setHistory] = useState({ canUndo: false, canRedo: false })
    // Toolbox and flyout colours are read from the active theme so the canvas
    // follows dark mode and color presets instead of Blockly's light defaults.
    const card = useThemeColor('--card') ?? '#ffffff'
    const foreground = useThemeColor('--foreground') ?? '#1d2129'
    const mutedForeground = useThemeColor('--muted-foreground') ?? '#86909c'
    const border = useThemeColor('--border') ?? '#e5e6eb'
    const primary = useThemeColor('--primary') ?? '#165dff'

    useImperativeHandle(
      ref,
      () => ({
        highlight: (id) => {
          const editor = workspace.current
          const root = editor
            ?.getTopBlocks(false)
            .find((block) => block.data === id)
          if (!editor || !root) return
          editor.centerOnBlock(root.id)
          editor.highlightBlock(root.id)
          clearTimeout(highlightTimer.current)
          highlightTimer.current = setTimeout(
            () => editor.highlightBlock(null),
            HIGHLIGHT_MS
          )
        },
        addRule: (rule) => {
          const editor = workspace.current
          if (!editor) return
          // Adding a rule is one edit, so one undo removes the whole rule.
          Blockly.Events.setGroup(true)
          try {
            appendRuleBlock(editor, rule, nextRulePosition(editor))
          } finally {
            Blockly.Events.setGroup(false)
          }
        },
      }),
      []
    )

    useEffect(() => () => clearTimeout(highlightTimer.current), [])

    useEffect(() => {
      if (!container.current) return
      const locale = i18n.resolvedLanguage || i18n.language
      const locales: Record<string, typeof English> = {
        en: English,
        zh: Chinese,
        zhCN: Chinese,
        'zh-CN': Chinese,
        zhTW: TraditionalChinese,
        'zh-TW': TraditionalChinese,
        fr: French,
        ja: Japanese,
        ru: Russian,
        vi: Vietnamese,
      }
      const messages: Record<string, string> = {}
      for (const [key, value] of Object.entries(locales[locale] ?? English)) {
        if (typeof value === 'string') messages[key] = value
      }
      Blockly.setLocale(messages)
      defineRuleBlocks(t)
      const themeName = `custom-rules-${themeSequence++}`
      const editor = Blockly.inject(container.current, {
        toolbox: ruleToolbox(t),
        media: '/blockly/',
        trashcan: true,
        sounds: false,
        renderer: 'zelos',
        maxBlocks: MAX_BLOCKS,
        move: { scrollbars: true, drag: true, wheel: true },
        zoom: {
          controls: true,
          wheel: false,
          startScale: 0.85,
          minScale: 0.35,
          maxScale: 1.3,
        },
        grid: { spacing: 24, length: 2, colour: border, snap: true },
        theme: Blockly.Theme.defineTheme(themeName, {
          name: themeName,
          base: Blockly.Themes.Zelos,
          componentStyles: {
            workspaceBackgroundColour: 'transparent',
            toolboxBackgroundColour: card,
            flyoutBackgroundColour: card,
            flyoutForegroundColour: foreground,
            flyoutOpacity: 1,
            scrollbarColour: mutedForeground,
            scrollbarOpacity: 0.3,
            insertionMarkerColour: mutedForeground,
            insertionMarkerOpacity: 0.3,
            markerColour: primary,
            cursorColour: primary,
          },
        }),
      })
      workspace.current = editor
      if (transient.current) {
        // Restoring the previous canvas must not become an undoable edit.
        Blockly.Events.disable()
        try {
          Blockly.serialization.workspaces.load(transient.current, editor)
        } finally {
          Blockly.Events.enable()
        }
      } else loadRuleWorkspace(editor, latest.current.initialDocument)

      const publish = () => {
        const stacks = {
          canUndo: editor.getUndoStack().length > 0,
          canRedo: editor.getRedoStack().length > 0,
        }
        setHistory(stacks)
        try {
          latest.current.onChange({
            ...readRuleWorkspace(editor, t),
            ...stacks,
          })
        } catch (error) {
          latest.current.onChange({
            rules: [],
            layout: {},
            ...stacks,
            error:
              error instanceof Error
                ? error.message
                : t('Invalid custom rule configuration'),
          })
        }
      }
      sync.current = publish
      // One burst of block changes is read once; the rules are never read
      // per keystroke.
      let queued = false
      let timer: ReturnType<typeof setTimeout> | undefined
      const flush = () => {
        queued = false
        timer = undefined
        publish()
      }
      const change = (event: Blockly.Events.Abstract) => {
        if (event.isUiEvent) return
        clearTimeout(timer)
        if (event.type === Blockly.Events.BLOCK_FIELD_INTERMEDIATE_CHANGE) {
          timer = setTimeout(flush, FIELD_EDIT_DEBOUNCE_MS)
          return
        }
        if (queued) return
        queued = true
        queueMicrotask(flush)
      }
      editor.addChangeListener(change)
      const resize = new ResizeObserver(() => Blockly.svgResize(editor))
      resize.observe(container.current)
      latest.current.onReady?.()
      return () => {
        clearTimeout(timer)
        transient.current = Blockly.serialization.workspaces.save(editor)
        editor.removeChangeListener(change)
        resize.disconnect()
        if (keyboardNavigation.current) {
          Blockly.keyboardNavigationController.setIsActive(false)
          keyboardNavigation.current = false
        }
        editor.dispose()
        workspace.current = null
      }
    }, [
      t,
      i18n.language,
      i18n.resolvedLanguage,
      border,
      card,
      foreground,
      mutedForeground,
      primary,
    ])

    const stepHistory = (redo: boolean) => {
      workspace.current?.undo(redo)
      sync.current()
    }
    const arrange = () => {
      workspace.current?.cleanUp()
      sync.current()
    }
    const startKeyboardNavigation = () => {
      const editor = workspace.current
      if (!editor) return
      keyboardNavigation.current = true
      Blockly.keyboardNavigationController.setIsActive(true)
      const selected = Blockly.getSelected()
      const target =
        selected instanceof Blockly.BlockSvg
          ? selected
          : editor.getTopBlocks(true)[0]
      if (target instanceof Blockly.BlockSvg) {
        Blockly.getFocusManager().focusNode(target)
      } else {
        Blockly.getFocusManager().focusTree(editor)
      }
    }

    return (
      <div className='space-y-2'>
        <div
          role='group'
          aria-label={t('Block workspace tools')}
          className='flex flex-wrap gap-2'
        >
          <Button
            variant='outline'
            size='sm'
            disabled={!history.canUndo}
            onClick={() => stepHistory(false)}
          >
            {t('Undo')}
          </Button>
          <Button
            variant='outline'
            size='sm'
            disabled={!history.canRedo}
            onClick={() => stepHistory(true)}
          >
            {t('Redo')}
          </Button>
          <Button variant='outline' size='sm' onClick={arrange}>
            {t('Arrange blocks')}
          </Button>
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    variant='outline'
                    size='sm'
                    onClick={startKeyboardNavigation}
                  />
                }
              >
                {t('Keyboard navigation')}
              </TooltipTrigger>
              <TooltipContent>
                {t(
                  'Move between blocks with the arrow keys. Press Esc to leave keyboard navigation.'
                )}
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>
        </div>
        <div
          ref={container}
          role='region'
          aria-label={t('Rule blocks workspace')}
          tabIndex={0}
          className='bg-card text-card-foreground h-[620px] min-h-[420px] w-full overflow-hidden rounded-lg border'
        />
        <p className='text-muted-foreground text-xs'>
          {t(
            'Drag blocks from the toolbox and snap them together. Right-click a block to duplicate or delete it. Keyboard navigation is also available.'
          )}
        </p>
      </div>
    )
  }
)
