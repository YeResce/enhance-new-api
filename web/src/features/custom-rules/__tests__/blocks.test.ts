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
  appendRuleBlock,
  defineRuleBlocks,
  loadRuleWorkspace,
  nextRulePosition,
  readRuleWorkspace,
} from '../blocks'
import { RULE_POLICY_LIMITS } from '../lib/rule-policy-schema'
import { customRuleTemplate } from '../templates'
import type { Condition, Rule, RuleDocument } from '../types'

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

const emailRule = (id: string): Rule =>
  customRuleTemplate('email', id, 'Email rule')
const nestedNot = (depth: number): Condition =>
  depth === 1
    ? {
        kind: 'compare',
        field: 'email_domain',
        op: 'eq',
        value: 'example.invalid',
      }
    : { kind: 'not', children: [nestedNot(depth - 1)] }
const documentWith = (rules: Rule[], layout: RuleDocument['layout'] = {}) => ({
  policy: {
    version: 1 as const,
    enabled: false,
    mode: 'monitor' as const,
    rules,
  },
  layout,
})
const addRules = (rules: Rule[]) => {
  Blockly.Events.disable()
  try {
    rules.forEach((rule, index) =>
      appendRuleBlock(workspace, rule, {
        x: 30 + index * 35,
        y: 30 + index * 300,
      })
    )
  } finally {
    Blockly.Events.enable()
  }
}

test('fingerprint and subnet conditions are read as equality', () => {
  loadRuleWorkspace(workspace, documentWith([emailRule('email-rule')]))
  const text = workspace.getBlocksByType('rule_text')[0]
  text.setFieldValue('fingerprint', 'FIELD')
  text.setFieldValue('contains', 'OP')
  text.setFieldValue('a'.repeat(64), 'VALUE')
  expect(readRuleWorkspace(workspace, i18next.t).rules[0].when).toEqual({
    kind: 'compare',
    field: 'fingerprint',
    op: 'eq',
    value: 'a'.repeat(64),
  })
})

test.each([
  {
    field: 'fingerprint',
    value: 'short',
    message: 'Enter a 64-character device fingerprint',
  },
  {
    field: 'ip_prefix',
    value: '10.0.0.0',
    message: 'Enter a valid IPv4 or IPv6 subnet',
  },
  { field: 'user_agent', value: '', message: 'Enter a value' },
])(
  'a $field condition with "$value" cannot be saved',
  ({ field, value, message }) => {
    loadRuleWorkspace(workspace, documentWith([emailRule('email-rule')]))
    const text = workspace.getBlocksByType('rule_text')[0]
    text.setFieldValue(field, 'FIELD')
    text.setFieldValue(value, 'VALUE')
    expect(() => readRuleWorkspace(workspace, i18next.t)).toThrow(message)
  }
)

test('a subnet without a prefix length cannot be saved', () => {
  const rule = emailRule('ip-rule')
  rule.when = {
    kind: 'compare',
    field: 'ip',
    op: 'in_cidr',
    value: '192.0.2.0',
  }
  loadRuleWorkspace(workspace, documentWith([rule]))
  expect(() => readRuleWorkspace(workspace, i18next.t)).toThrow(
    'Enter a valid IPv4 or IPv6 subnet'
  )
  workspace.getBlocksByType('rule_ip')[0].setFieldValue('192.0.2.0/24', 'VALUE')
  expect(readRuleWorkspace(workspace, i18next.t).rules[0].when).toEqual({
    kind: 'compare',
    field: 'ip',
    op: 'in_cidr',
    value: '192.0.2.0/24',
  })
})

test('fifty rules can be saved and a fifty-first cannot', () => {
  addRules(
    Array.from({ length: RULE_POLICY_LIMITS.maxRules }, (_, index) =>
      emailRule(`rule-${index}`)
    )
  )
  expect(readRuleWorkspace(workspace, i18next.t).rules).toHaveLength(
    RULE_POLICY_LIMITS.maxRules
  )
  addRules([emailRule('one-too-many')])
  expect(() => readRuleWorkspace(workspace, i18next.t)).toThrow(
    'A maximum of 50 rules'
  )
})

test('a fifth action cannot be saved', () => {
  const rule = emailRule('actions-rule')
  rule.actions = [1, 2, 3, 4].map((score) => ({ kind: 'score', score }))
  addRules([rule])
  expect(readRuleWorkspace(workspace, i18next.t).rules[0].actions).toHaveLength(
    4
  )
  const last = workspace.getBlocksByType('rule_score')[3]
  const extra = workspace.newBlock('rule_score')
  extra.setFieldValue(5, 'SCORE')
  if (last.nextConnection && extra.previousConnection) {
    last.nextConnection.connect(extra.previousConnection)
  }
  expect(() => readRuleWorkspace(workspace, i18next.t)).toThrow(
    'Use at most four actions per rule.'
  )
})

test('five levels of nesting are accepted and six are rejected', () => {
  const rule = emailRule('nested-rule')
  rule.when = nestedNot(5)
  addRules([rule])
  expect(readRuleWorkspace(workspace, i18next.t).rules[0].when).toEqual(
    nestedNot(5)
  )
  workspace.clear()
  const deeper = emailRule('deeper-rule')
  deeper.when = nestedNot(6)
  addRules([deeper])
  expect(() => readRuleWorkspace(workspace, i18next.t)).toThrow(
    'nesting is limited to five levels'
  )
})

test('a rule without a name cannot be saved', () => {
  loadRuleWorkspace(workspace, documentWith([emailRule('email-rule')]))
  workspace.getBlocksByType('rule_event')[0].setFieldValue('   ', 'NAME')
  expect(() => readRuleWorkspace(workspace, i18next.t)).toThrow(
    'Enter a rule name.'
  )
})

test('a disabled rule keeps its state when loaded and read', () => {
  const rule = emailRule('disabled-rule')
  rule.enabled = false
  loadRuleWorkspace(workspace, documentWith([rule]))
  expect(readRuleWorkspace(workspace, i18next.t).rules[0].enabled).toBe(false)
})

test('rules without a saved position are stacked below the existing ones', () => {
  loadRuleWorkspace(
    workspace,
    documentWith([emailRule('first'), emailRule('second')], {
      first: { x: 40, y: 70 },
    })
  )
  expect(readRuleWorkspace(workspace, i18next.t).layout).toEqual({
    first: { x: 40, y: 70 },
    second: { x: 65, y: 330 },
  })
  expect(nextRulePosition(workspace)).toEqual({ x: 30, y: 390 })
  workspace.clear()
  expect(nextRulePosition(workspace)).toEqual({ x: 30, y: 30 })
})
