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
import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'

import {
  defineRuleBlocks,
  loadRuleWorkspace,
  readRuleWorkspace,
  ruleToolbox,
} from './blocks'
import type { RuleDocument, WorkspaceDraft } from './types'

export interface RuleWorkspaceHandle {
  highlight: (id: string) => void
}
interface Props {
  initialDocument: RuleDocument
  onChange: (draft: WorkspaceDraft) => void
}

export const RuleWorkspace = forwardRef<RuleWorkspaceHandle, Props>(
  function RuleWorkspace(props, ref) {
    const { t, i18n } = useTranslation()
    const container = useRef<HTMLDivElement>(null)
    const workspace = useRef<Blockly.WorkspaceSvg | null>(null)
    const latest = useRef(props)
    latest.current = props
    const transient = useRef<ReturnType<
      typeof Blockly.serialization.workspaces.save
    > | null>(null)
    useImperativeHandle(
      ref,
      () => ({
        highlight: (id) => {
          const root = workspace.current
            ?.getTopBlocks(false)
            .find((block) => block.data === id)
          if (root && workspace.current) {
            workspace.current.centerOnBlock(root.id)
            workspace.current.highlightBlock(root.id)
          }
        },
      }),
      []
    )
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
      const editor = Blockly.inject(container.current, {
        toolbox: ruleToolbox(t),
        media: '/blockly/',
        trashcan: true,
        sounds: false,
        renderer: 'zelos',
        maxBlocks: 200,
        move: { scrollbars: true, drag: true, wheel: true },
        zoom: {
          controls: true,
          wheel: false,
          startScale: 0.85,
          minScale: 0.35,
          maxScale: 1.3,
        },
        grid: { spacing: 24, length: 2, colour: '#ccd2db', snap: true },
      })
      workspace.current = editor
      if (transient.current) {
        Blockly.serialization.workspaces.load(transient.current, editor)
      } else loadRuleWorkspace(editor, latest.current.initialDocument)
      const change = (event: Blockly.Events.Abstract) => {
        if (event.isUiEvent) return
        try {
          latest.current.onChange(readRuleWorkspace(editor, t))
        } catch (error) {
          latest.current.onChange({
            rules: [],
            layout: {},
            error:
              error instanceof Error
                ? error.message
                : t('Invalid custom rule configuration'),
          })
        }
      }
      editor.addChangeListener(change)
      const resize = new ResizeObserver(() => Blockly.svgResize(editor))
      resize.observe(container.current)
      return () => {
        transient.current = Blockly.serialization.workspaces.save(editor)
        editor.removeChangeListener(change)
        resize.disconnect()
        editor.dispose()
        workspace.current = null
      }
    }, [t, i18n.language, i18n.resolvedLanguage])
    return (
      <div className='space-y-2'>
        <div className='flex flex-wrap gap-2'>
          <Button
            variant='outline'
            size='sm'
            onClick={() => workspace.current?.undo(false)}
          >
            {t('Undo')}
          </Button>
          <Button
            variant='outline'
            size='sm'
            onClick={() => workspace.current?.undo(true)}
          >
            {t('Redo')}
          </Button>
          <Button
            variant='outline'
            size='sm'
            onClick={() => workspace.current?.cleanUp()}
          >
            {t('Arrange blocks')}
          </Button>
          <Button
            variant='outline'
            size='sm'
            onClick={() => {
              Blockly.keyboardNavigationController.setIsActive(true)
              const editor = workspace.current
              if (editor) {
                const root = editor.getTopBlocks(true)[0]
                if (root instanceof Blockly.BlockSvg) {
                  Blockly.getFocusManager().focusNode(root)
                } else {
                  Blockly.getFocusManager().focusTree(editor)
                }
              }
            }}
          >
            {t('Keyboard navigation')}
          </Button>
        </div>
        <div
          ref={container}
          role='region'
          aria-label={t('Rule blocks workspace')}
          tabIndex={0}
          className='h-[620px] min-h-[420px] w-full overflow-hidden rounded-lg border bg-white text-slate-950'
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
