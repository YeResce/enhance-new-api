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
import { expect, test } from 'vitest'

import { customRuleTemplate } from '../../templates'
import type { Condition, Rule } from '../../types'
import {
  formatRulePolicy,
  parseRulePolicy,
  RULE_POLICY_LIMITS,
  type RulePolicy,
} from '../rule-policy-schema'

const policy = (rules: Rule[]): RulePolicy => ({
  version: 1,
  enabled: true,
  mode: 'monitor',
  rules,
})

const leaf = (condition: Partial<Extract<Condition, { kind: 'compare' }>> = {}): Condition => ({
  kind: 'compare',
  field: 'email_domain',
  op: 'eq',
  value: 'example.invalid',
  ...condition,
})

const nestedNot = (depth: number): Condition =>
  depth === 1 ? leaf() : { kind: 'not', children: [nestedNot(depth - 1)] }

const invalidCases: {
  name: string
  policy: RulePolicy
  path: string
  message: RegExp
}[] = [
  {
    name: 'an unknown rule property',
    policy: policy([{ ...customRuleTemplate('email', 'rule', 'Rule'), script: 'x' } as Rule]),
    path: 'rules[0]',
    message: /Unrecognized key/,
  },
  {
    name: 'an unknown field',
    policy: policy([{ ...customRuleTemplate('email', 'rule', 'Rule'), when: leaf({ field: 'password' as never }) }]),
    path: 'rules[0].when.field',
    message: /invalid/i,
  },
  {
    name: 'an operator the field does not support',
    policy: policy([{ ...customRuleTemplate('email', 'rule', 'Rule'), when: leaf({ field: 'fingerprint', op: 'contains', value: 'abc' }) }]),
    path: 'rules[0].when',
    message: /operator "contains" is not supported for field "fingerprint"/,
  },
  {
    name: 'an all group with one condition',
    policy: policy([{ ...customRuleTemplate('email', 'rule', 'Rule'), when: { kind: 'all', children: [leaf()] } }]),
    path: 'rules[0].when',
    message: /"all" needs exactly 2 conditions/,
  },
  {
    name: 'a not group with two conditions',
    policy: policy([{ ...customRuleTemplate('email', 'rule', 'Rule'), when: { kind: 'not', children: [leaf(), leaf()] } }]),
    path: 'rules[0].when',
    message: /"not" needs exactly 1 condition/,
  },
  {
    name: 'six levels of nesting',
    policy: policy([{ ...customRuleTemplate('email', 'rule', 'Rule'), when: nestedNot(6) }]),
    path: 'rules[0].when',
    message: new RegExp(`nested at most ${RULE_POLICY_LIMITS.maxDepth} levels`),
  },
  {
    name: 'a challenge on an OAuth rule',
    policy: policy([{ ...customRuleTemplate('email', 'rule', 'Rule'), scope: 'oauth_register', actions: [{ kind: 'challenge' }] }]),
    path: 'rules[0].actions[0]',
    message: /OAuth registration does not support "challenge"/,
  },
  {
    name: 'the honeypot field on an OAuth rule',
    policy: policy([{ ...customRuleTemplate('email', 'rule', 'Rule'), scope: 'oauth_register', when: leaf({ field: 'honeypot_filled', value: true }) }]),
    path: 'rules[0].when',
    message: /unavailable for the "oauth_register" event/,
  },
  {
    name: 'the verification age outside registration',
    policy: policy([{ ...customRuleTemplate('email', 'rule', 'Rule'), scope: 'verification', when: leaf({ field: 'verification_age_seconds', op: 'lt', value: 5 }) }]),
    path: 'rules[0].when',
    message: /unavailable for the "verification" event/,
  },
  {
    name: 'reject combined with another action',
    policy: policy([{ ...customRuleTemplate('email', 'rule', 'Rule'), actions: [{ kind: 'reject' }, { kind: 'score', score: 3 }] }]),
    path: 'rules[0].actions',
    message: /"reject" must be the only action/,
  },
  {
    name: 'five actions',
    policy: policy([{ ...customRuleTemplate('email', 'rule', 'Rule'), actions: [{ kind: 'score', score: 1 }, { kind: 'score', score: 2 }, { kind: 'score', score: 3 }, { kind: 'score', score: 4 }, { kind: 'score', score: 5 }] }]),
    path: 'rules[0].actions',
    message: new RegExp(`at most ${RULE_POLICY_LIMITS.maxActions} actions`),
  },
  {
    name: 'two score actions',
    policy: policy([{ ...customRuleTemplate('email', 'rule', 'Rule'), actions: [{ kind: 'score', score: 1 }, { kind: 'score', score: 2 }] }]),
    path: 'rules[0].actions[1]',
    message: /duplicate action "score"/,
  },
  {
    name: 'a duplicate rule id',
    policy: policy([customRuleTemplate('email', 'rule', 'First'), customRuleTemplate('device', 'rule', 'Second')]),
    path: 'rules[1].id',
    message: /duplicate rule id "rule"/,
  },
  {
    name: 'an id with uppercase letters',
    policy: policy([customRuleTemplate('email', 'Rule', 'Rule')]),
    path: 'rules[0].id',
    message: /lowercase letters/,
  },
  {
    name: 'a blank name',
    policy: policy([customRuleTemplate('email', 'rule', '   ')]),
    path: 'rules[0].name',
    message: /enter a rule name/,
  },
  {
    name: 'a string where a boolean is expected',
    policy: policy([{ ...customRuleTemplate('email', 'rule', 'Rule'), when: leaf({ field: 'device_seen', value: 'yes' }) }]),
    path: 'rules[0].when',
    message: /expected true or false/,
  },
  {
    name: 'a negative count',
    policy: policy([{ ...customRuleTemplate('email', 'rule', 'Rule'), when: leaf({ field: 'builtin_score', op: 'gte', value: -1 }) }]),
    path: 'rules[0].when',
    message: /expected a non-negative integer/,
  },
  {
    name: 'text longer than the byte limit',
    policy: policy([{ ...customRuleTemplate('email', 'rule', 'Rule'), when: leaf({ op: 'contains', value: 'é'.repeat(200) }) }]),
    path: 'rules[0].when',
    message: new RegExp(`1 to ${RULE_POLICY_LIMITS.maxTextBytes} bytes`),
  },
  {
    name: 'fifty-one rules',
    policy: policy(Array.from({ length: RULE_POLICY_LIMITS.maxRules + 1 }, (_, index) => customRuleTemplate('email', `rule-${index}`, `Rule ${index}`))),
    path: 'rules',
    message: new RegExp(`at most ${RULE_POLICY_LIMITS.maxRules} rules`),
  },
  {
    name: 'an unsupported version',
    policy: { ...policy([]), version: 2 as never },
    path: 'version',
    message: /invalid/i,
  },
]

test('a formatted policy parses back unchanged', () => {
  const source = policy([
    customRuleTemplate('device', 'device-rule', 'Device rule'),
    customRuleTemplate('script', 'script-rule', 'Script rule'),
  ])
  const result = parseRulePolicy(formatRulePolicy(source))
  expect(result).toEqual({ policy: source })
})

test('invalid JSON reports a syntax issue without a path', () => {
  const result = parseRulePolicy('{')
  expect('issue' in result).toBe(true)
  expect(result).toMatchObject({ issue: { path: '', message: expect.any(String) } })
})

test.each(invalidCases)('$name is reported at its location', ({ policy: invalid, path, message }) => {
  const result = parseRulePolicy(JSON.stringify(invalid))
  expect(result).toMatchObject({ issue: { path, message } })
})

test('five levels of nesting stay within the limit', () => {
  const source = policy([{ ...customRuleTemplate('email', 'rule', 'Rule'), when: nestedNot(5) }])
  expect(parseRulePolicy(JSON.stringify(source))).toEqual({ policy: source })
})
