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
import i18next from 'i18next'
import { afterEach, beforeEach, expect, test } from 'vitest'

import {
  defineRuleBlocks,
  loadRuleWorkspace,
  readRuleWorkspace,
} from '../blocks'
import { customRuleTemplate } from '../templates'
import type { RuleDocument } from '../types'

let workspace: Blockly.Workspace
beforeEach(() => {
  defineRuleBlocks(i18next.t)
  workspace = new Blockly.Workspace()
})
afterEach(() => workspace.dispose())

const document = (): RuleDocument => ({
  policy: {
    version: 1,
    enabled: false,
    mode: 'monitor',
    rules: [customRuleTemplate('device', 'device-rule', 'Repeated device')],
  },
  layout: { 'device-rule': { x: 40, y: 70 } },
})

test('loading saved rules restores editable block parameters and positions', () => {
  const saved = document()
  loadRuleWorkspace(workspace, saved)
  const draft = readRuleWorkspace(workspace, i18next.t)
  expect(draft.rules).toEqual(saved.policy.rules)
  expect(draft.layout).toEqual(saved.layout)
  const count = workspace
    .getAllBlocks(false)
    .find((block) => block.type === 'rule_number')
  count?.setFieldValue(9, 'VALUE')
  const changed = readRuleWorkspace(workspace, i18next.t).rules[0].when
  expect(changed).toMatchObject({
    kind: 'all',
    children: [expect.anything(), { kind: 'compare', value: 9 }],
  })
})

test('loose blocks and missing condition sockets prevent saving', () => {
  loadRuleWorkspace(workspace, document())
  const loose = workspace.newBlock('rule_boolean')
  expect(() => readRuleWorkspace(workspace, i18next.t)).toThrow(
    'Attach loose blocks'
  )
  loose.dispose()
  workspace
    .getAllBlocks(false)
    .find((block) => block.type === 'rule_number')
    ?.dispose()
  expect(() => readRuleWorkspace(workspace, i18next.t)).toThrow(
    'Connect all conditions'
  )
})

test.each(['device', 'email', 'script'] as const)(
  'the %s template round trips without changing behavior',
  (kind) => {
    const saved = document()
    saved.policy.rules = [customRuleTemplate(kind, 'template-rule', 'Template')]
    saved.layout = {}
    loadRuleWorkspace(workspace, saved)
    expect(readRuleWorkspace(workspace, i18next.t).rules).toEqual(
      saved.policy.rules
    )
  }
)

test('nested NOT conditions and multiple actions preserve their structure', () => {
  const saved = document()
  saved.policy.rules[0].when = {
    kind: 'not',
    children: [
      { kind: 'compare', field: 'device_seen', op: 'eq', value: true },
    ],
  }
  saved.policy.rules[0].actions = [
    { kind: 'score', score: 4 },
    { kind: 'deny_invitation' },
  ]
  loadRuleWorkspace(workspace, saved)
  expect(readRuleWorkspace(workspace, i18next.t).rules).toEqual(
    saved.policy.rules
  )
})

test('duplicating a complete rule assigns a distinct stable rule identifier', () => {
  loadRuleWorkspace(workspace, document())
  const root = workspace.getTopBlocks(false)[0]
  const state = Blockly.serialization.blocks.save(root)
  if (!state) throw new Error('Missing block state')
  Blockly.serialization.blocks.append(state, workspace)
  const draft = readRuleWorkspace(workspace, i18next.t)
  expect(draft.rules).toHaveLength(2)
  expect(new Set(draft.rules.map((rule) => rule.id)).size).toBe(2)
  expect(
    readRuleWorkspace(workspace, i18next.t).rules.map((rule) => rule.id)
  ).toEqual(draft.rules.map((rule) => rule.id))
})
