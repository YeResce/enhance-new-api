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
import type { TFunction } from 'i18next'

import type {
  Action,
  Condition,
  FieldName,
  Operator,
  Rule,
  RuleDocument,
  Scope,
  WorkspaceDraft,
} from './types'

export function defineRuleBlocks(t: TFunction) {
  for (const type of [
    'rule_event',
    'rule_group',
    'rule_not',
    'rule_boolean',
    'rule_number',
    'rule_ip',
    'rule_reject',
    'rule_action',
    'rule_score',
    'rule_text',
  ]) {
    delete Blockly.Blocks[type]
  }
  const scopes: [string, string][] = [
    [t('Registration'), 'register'],
    [t('Email verification'), 'verification'],
    [t('OAuth registration'), 'oauth_register'],
  ]
  const textFields: [string, string][] = [
    [t('User agent'), 'user_agent'],
    [t('Email domain'), 'email_domain'],
    [t('Device fingerprint'), 'fingerprint'],
    [t('IP subnet'), 'ip_prefix'],
  ]
  const numberFields: [string, string][] = [
    [t('Subnet registrations in the last hour'), 'subnet_registrations_1h'],
    [t('Seconds since verification email'), 'verification_age_seconds'],
    [t('Built-in risk score'), 'builtin_score'],
  ]
  const booleanFields: [string, string][] = [
    [t('Device was used before'), 'device_seen'],
    [t('Device fingerprint is present'), 'fingerprint_present'],
    [t('Mailbox is already registered'), 'mailbox_registered'],
    [t('Honeypot is filled'), 'honeypot_filled'],
  ]
  Blockly.defineBlocksWithJsonArray([
    {
      type: 'rule_event',
      message0: t('When %1 rule %2 enabled %3'),
      args0: [
        { type: 'field_dropdown', name: 'SCOPE', options: scopes },
        { type: 'field_input', name: 'NAME', text: t('New rule') },
        { type: 'field_checkbox', name: 'ENABLED', checked: true },
      ],
      message1: t('If %1'),
      args1: [{ type: 'input_value', name: 'WHEN', check: 'Boolean' }],
      message2: t('Then %1'),
      args2: [{ type: 'input_statement', name: 'DO', check: 'RuleAction' }],
      colour: 40,
      tooltip: t('Connect a condition and at least one action'),
    },
    {
      type: 'rule_group',
      message0: '%1',
      args0: [
        {
          type: 'field_dropdown',
          name: 'MODE',
          options: [
            [t('All conditions'), 'all'],
            [t('Any condition'), 'any'],
          ],
        },
      ],
      message1: '%1',
      args1: [{ type: 'input_value', name: 'A', check: 'Boolean' }],
      message2: '%1',
      args2: [{ type: 'input_value', name: 'B', check: 'Boolean' }],
      output: 'Boolean',
      colour: 215,
    },
    {
      type: 'rule_not',
      message0: t('Not %1'),
      args0: [{ type: 'input_value', name: 'A', check: 'Boolean' }],
      output: 'Boolean',
      colour: 215,
    },
    {
      type: 'rule_boolean',
      message0: '%1 %2',
      args0: [
        { type: 'field_dropdown', name: 'FIELD', options: booleanFields },
        {
          type: 'field_dropdown',
          name: 'VALUE',
          options: [
            [t('Yes'), 'true'],
            [t('No'), 'false'],
          ],
        },
      ],
      output: 'Boolean',
      colour: 125,
    },
    {
      type: 'rule_number',
      message0: '%1 %2 %3',
      args0: [
        { type: 'field_dropdown', name: 'FIELD', options: numberFields },
        {
          type: 'field_dropdown',
          name: 'OP',
          options: [
            ['≥', 'gte'],
            ['>', 'gt'],
            ['≤', 'lte'],
            ['<', 'lt'],
            ['=', 'eq'],
            ['≠', 'neq'],
          ],
        },
        {
          type: 'field_number',
          name: 'VALUE',
          value: 5,
          min: 0,
          max: 1000000,
          precision: 1,
        },
      ],
      output: 'Boolean',
      colour: 125,
    },
    {
      type: 'rule_ip',
      message0: t('IP address %1 %2'),
      args0: [
        {
          type: 'field_dropdown',
          name: 'OP',
          options: [
            [t('Belongs to subnet'), 'in_cidr'],
            [t('Equals'), 'eq'],
          ],
        },
        { type: 'field_input', name: 'VALUE', text: '192.0.2.0/24' },
      ],
      output: 'Boolean',
      colour: 125,
    },
    {
      type: 'rule_reject',
      message0: t('Reject request'),
      previousStatement: 'RuleAction',
      colour: 285,
    },
    {
      type: 'rule_action',
      message0: '%1',
      args0: [
        {
          type: 'field_dropdown',
          name: 'ACTION',
          options: [
            [t('Disable invitation eligibility'), 'deny_invitation'],
            [t('Require security verification'), 'challenge'],
          ],
        },
      ],
      previousStatement: 'RuleAction',
      nextStatement: 'RuleAction',
      colour: 285,
    },
    {
      type: 'rule_score',
      message0: t('Add %1 risk points'),
      args0: [
        {
          type: 'field_number',
          name: 'SCORE',
          value: 3,
          min: 1,
          max: 100,
          precision: 1,
        },
      ],
      previousStatement: 'RuleAction',
      nextStatement: 'RuleAction',
      colour: 285,
    },
  ])
  Blockly.Blocks.rule_text = {
    init(this: Blockly.Block) {
      this.appendDummyInput()
        .appendField(new Blockly.FieldDropdown(textFields), 'FIELD')
        .appendField(
          new Blockly.FieldDropdown(() => {
            if (
              this.getFieldValue('FIELD') === 'fingerprint' ||
              this.getFieldValue('FIELD') === 'ip_prefix'
            ) {
              return [[t('Equals'), 'eq']]
            }
            return [
              [t('Contains'), 'contains'],
              [t('Equals'), 'eq'],
              [t('Does not equal'), 'neq'],
              [t('Starts with'), 'prefix'],
              [t('Ends with'), 'suffix'],
              [t('Matches regular expression'), 'regex'],
            ]
          }),
          'OP'
        )
        .appendField(new Blockly.FieldTextInput('example.invalid'), 'VALUE')
      this.setOutput(true, 'Boolean')
      this.setColour(125)
      this.setOnChange(() => {
        const field = this.getFieldValue('FIELD')
        if (
          (field === 'fingerprint' || field === 'ip_prefix') &&
          this.getFieldValue('OP') !== 'eq'
        ) {
          this.setFieldValue('eq', 'OP')
        }
      })
    },
  }
}

export function ruleToolbox(
  t: TFunction
): Blockly.utils.toolbox.ToolboxDefinition {
  return {
    kind: 'categoryToolbox',
    contents: [
      {
        kind: 'category',
        name: t('Events'),
        colour: '40',
        contents: [{ kind: 'block', type: 'rule_event' }],
      },
      {
        kind: 'category',
        name: t('Conditions'),
        colour: '125',
        contents: ['rule_boolean', 'rule_number', 'rule_text', 'rule_ip'].map(
          (type) => ({ kind: 'block', type })
        ),
      },
      {
        kind: 'category',
        name: t('Condition groups'),
        colour: '215',
        contents: ['rule_group', 'rule_not'].map((type) => ({
          kind: 'block',
          type,
        })),
      },
      {
        kind: 'category',
        name: t('Actions'),
        colour: '285',
        contents: ['rule_action', 'rule_score', 'rule_reject'].map((type) => ({
          kind: 'block',
          type,
        })),
      },
    ],
  }
}

function readCondition(
  block: Blockly.Block | null,
  depth: number,
  t: TFunction
): Condition {
  if (!block || depth > 5) {
    throw new Error(
      t('Connect all conditions; nesting is limited to five levels.')
    )
  }
  if (block.type === 'rule_group') {
    return {
      kind: block.getFieldValue('MODE') as 'all' | 'any',
      children: [
        readCondition(block.getInputTargetBlock('A'), depth + 1, t),
        readCondition(block.getInputTargetBlock('B'), depth + 1, t),
      ],
    }
  }
  if (block.type === 'rule_not') {
    return {
      kind: 'not',
      children: [readCondition(block.getInputTargetBlock('A'), depth + 1, t)],
    }
  }
  if (block.type === 'rule_boolean') {
    return {
      kind: 'compare',
      field: block.getFieldValue('FIELD') as FieldName,
      op: 'eq',
      value: block.getFieldValue('VALUE') === 'true',
    }
  }
  if (block.type === 'rule_number') {
    return {
      kind: 'compare',
      field: block.getFieldValue('FIELD') as FieldName,
      op: block.getFieldValue('OP') as Operator,
      value: Number(block.getFieldValue('VALUE')),
    }
  }
  if (block.type === 'rule_text' || block.type === 'rule_ip') {
    return {
      kind: 'compare',
      field:
        block.type === 'rule_ip'
          ? 'ip'
          : (block.getFieldValue('FIELD') as FieldName),
      op: block.getFieldValue('OP') as Operator,
      value: String(block.getFieldValue('VALUE')),
    }
  }
  throw new Error(t('Unsupported block'))
}

export function readRuleWorkspace(
  workspace: Blockly.Workspace,
  t: TFunction
): WorkspaceDraft {
  const roots = workspace.getTopBlocks(true)
  if (roots.some((block) => block.type !== 'rule_event')) {
    throw new Error(t('Attach loose blocks before saving.'))
  }
  if (roots.length > 50) {
    throw new Error(t('A maximum of 50 rules is supported.'))
  }
  const seen = new Set<string>()
  const rules: Rule[] = [],
    layout: RuleDocument['layout'] = {}
  for (const root of roots) {
    let id = root.data
    if (!id || seen.has(id)) {
      id = `rule_${Blockly.utils.idGenerator
        .genUid()
        .replaceAll(/[^a-z0-9]/gi, '')
        .toLowerCase()}`
      root.data = id
    }
    seen.add(id)
    const actions: Action[] = []
    let action = root.getInputTargetBlock('DO')
    while (action) {
      if (actions.length >= 4) {
        throw new Error(t('Use at most four actions per rule.'))
      }
      if (action.type === 'rule_reject') actions.push({ kind: 'reject' })
      else if (action.type === 'rule_score') {
        actions.push({
          kind: 'score',
          score: Number(action.getFieldValue('SCORE')),
        })
      } else if (action.type === 'rule_action') {
        actions.push({
          kind: action.getFieldValue('ACTION') as
            | 'challenge'
            | 'deny_invitation',
        })
      } else throw new Error(t('Unsupported block'))
      action = action.getNextBlock()
    }
    if (!actions.length) {
      throw new Error(t('Connect at least one action to every event.'))
    }
    const name = String(root.getFieldValue('NAME')).trim()
    if (!name) throw new Error(t('Enter a rule name.'))
    rules.push({
      id,
      name,
      enabled: root.getFieldValue('ENABLED') === 'TRUE',
      scope: root.getFieldValue('SCOPE') as Scope,
      when: readCondition(root.getInputTargetBlock('WHEN'), 1, t),
      actions,
    })
    const position = root.getRelativeToSurfaceXY()
    layout[id] = { x: position.x, y: position.y }
  }
  return { rules, layout }
}

function newRuleBlock(
  workspace: Blockly.Workspace,
  type: string
): Blockly.Block {
  const block = workspace.newBlock(type)
  if (block instanceof Blockly.BlockSvg) {
    block.initSvg()
    block.render()
  }
  return block
}

function conditionBlock(
  workspace: Blockly.Workspace,
  condition: Condition
): Blockly.Block {
  if (condition.kind !== 'compare') {
    const block = newRuleBlock(
      workspace,
      condition.kind === 'not' ? 'rule_not' : 'rule_group'
    )
    if (condition.kind !== 'not') block.setFieldValue(condition.kind, 'MODE')
    const children = condition.children
    const first = conditionBlock(workspace, children[0])
    if (first.outputConnection) {
      block.getInput('A')?.connection?.connect(first.outputConnection)
    }
    if (condition.kind !== 'not') {
      const next = conditionBlock(workspace, children[1])
      if (next.outputConnection) {
        block.getInput('B')?.connection?.connect(next.outputConnection)
      }
    }
    return block
  }
  let type = 'rule_text'
  if (typeof condition.value === 'boolean') type = 'rule_boolean'
  else if (typeof condition.value === 'number') type = 'rule_number'
  else if (condition.field === 'ip') type = 'rule_ip'
  const block = newRuleBlock(workspace, type)
  if (type !== 'rule_ip') block.setFieldValue(condition.field, 'FIELD')
  if (type !== 'rule_boolean') block.setFieldValue(condition.op, 'OP')
  block.setFieldValue(String(condition.value), 'VALUE')
  return block
}

export function loadRuleWorkspace(
  workspace: Blockly.Workspace,
  document: RuleDocument
) {
  Blockly.Events.disable()
  try {
    workspace.clear()
    for (const [index, rule] of document.policy.rules.entries()) {
      const root = newRuleBlock(workspace, 'rule_event')
      root.data = rule.id
      root.setFieldValue(rule.name, 'NAME')
      root.setFieldValue(rule.scope, 'SCOPE')
      root.setFieldValue(rule.enabled ? 'TRUE' : 'FALSE', 'ENABLED')
      const when = conditionBlock(workspace, rule.when)
      if (when.outputConnection) {
        root.getInput('WHEN')?.connection?.connect(when.outputConnection)
      }
      let connection = root.getInput('DO')?.connection
      for (const action of rule.actions) {
        let type = 'rule_action'
        if (action.kind === 'reject') type = 'rule_reject'
        else if (action.kind === 'score') type = 'rule_score'
        const block = newRuleBlock(workspace, type)
        if (action.kind === 'score') block.setFieldValue(action.score, 'SCORE')
        else if (action.kind !== 'reject') {
          block.setFieldValue(action.kind, 'ACTION')
        }
        if (block.previousConnection) {
          connection?.connect(block.previousConnection)
        }
        connection = block.nextConnection
      }
      const position = document.layout[rule.id] ?? {
        x: 30 + index * 35,
        y: 30 + index * 300,
      }
      root.moveBy(position.x, position.y)
    }
    if (workspace instanceof Blockly.WorkspaceSvg) {
      workspace.render()
    }
  } finally {
    Blockly.Events.enable()
  }
}
