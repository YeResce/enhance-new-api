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
import { z } from 'zod'

import type {
  Condition,
  FieldName,
  Operator,
  Rule,
  RuleDocument,
  Scope,
} from '../types'

export type RulePolicy = RuleDocument['policy']
export interface RulePolicyIssue {
  /** Location inside the policy, for example `rules[0].when.children[1].op`. */
  path: string
  /** i18n key describing the problem; render it through `t()`. */
  messageKey: string
}
export type RulePolicyParseResult =
  | { policy: RulePolicy }
  | { issue: RulePolicyIssue }

/** Client mirror of the limits the server enforces when compiling rules. */
export const RULE_POLICY_LIMITS = {
  maxRules: 50,
  maxConditionNodes: 32,
  maxDepth: 5,
  maxActions: 4,
  maxNameLength: 80,
  maxIdLength: 40,
  maxTextBytes: 256,
  maxScore: 100,
} as const

const FIELD_NAMES = [
  'ip',
  'ip_prefix',
  'user_agent',
  'email_domain',
  'fingerprint',
  'fingerprint_present',
  'device_seen',
  'mailbox_registered',
  'honeypot_filled',
  'subnet_registrations_1h',
  'verification_age_seconds',
  'builtin_score',
] as const satisfies readonly FieldName[]

const BOOLEAN_FIELDS: ReadonlySet<FieldName> = new Set<FieldName>([
  'fingerprint_present',
  'device_seen',
  'mailbox_registered',
  'honeypot_filled',
])
const NUMBER_FIELDS: ReadonlySet<FieldName> = new Set<FieldName>([
  'subnet_registrations_1h',
  'verification_age_seconds',
  'builtin_score',
])

const TEXT_OPERATORS: readonly Operator[] = [
  'eq',
  'neq',
  'contains',
  'prefix',
  'suffix',
  'regex',
]
const NUMBER_OPERATORS: readonly Operator[] = [
  'eq',
  'neq',
  'gt',
  'gte',
  'lt',
  'lte',
]

/** Operators each field accepts, mirroring the server field registry. */
export const FIELD_OPERATORS: Record<FieldName, readonly Operator[]> = {
  ip: ['eq', 'in_cidr'],
  ip_prefix: ['eq'],
  user_agent: TEXT_OPERATORS,
  email_domain: TEXT_OPERATORS,
  fingerprint: ['eq'],
  fingerprint_present: ['eq'],
  device_seen: ['eq'],
  mailbox_registered: ['eq'],
  honeypot_filled: ['eq'],
  subnet_registrations_1h: NUMBER_OPERATORS,
  verification_age_seconds: NUMBER_OPERATORS,
  builtin_score: NUMBER_OPERATORS,
}

export const isBooleanField = (field: FieldName): boolean =>
  BOOLEAN_FIELDS.has(field)
export const isNumericField = (field: FieldName): boolean =>
  NUMBER_FIELDS.has(field)

interface SchemaIssue {
  path: (string | number)[]
  messageKey: string
}

const textEncoder = new TextEncoder()

function leafIssue(
  condition: Extract<Condition, { kind: 'compare' }>,
  scope: Scope
): string | null {
  if (!FIELD_OPERATORS[condition.field].includes(condition.op)) {
    return 'This operator is not supported for the selected field.'
  }
  if (
    (condition.field === 'verification_age_seconds' && scope !== 'register') ||
    (condition.field === 'honeypot_filled' && scope === 'oauth_register')
  ) {
    return 'This field is not available for the selected event.'
  }
  const value = condition.value
  if (isBooleanField(condition.field)) {
    return typeof value === 'boolean' ? null : 'Expected true or false.'
  }
  if (isNumericField(condition.field)) {
    return typeof value === 'number' &&
      Number.isSafeInteger(value) &&
      value >= 0
      ? null
      : 'Expected a non-negative integer.'
  }
  if (typeof value !== 'string') return 'Invalid condition value.'
  if (
    value.length === 0 ||
    textEncoder.encode(value).length > RULE_POLICY_LIMITS.maxTextBytes
  ) {
    return 'Condition text may be 1 to 256 bytes long.'
  }
  return null
}

function conditionIssues(
  condition: Condition,
  scope: Scope,
  path: (string | number)[]
): SchemaIssue[] {
  if (condition.kind === 'compare') {
    const issue = leafIssue(condition, scope)
    return issue ? [{ path, messageKey: issue }] : []
  }
  const issues: SchemaIssue[] = []
  if (condition.kind === 'not' && condition.children.length !== 1) {
    issues.push({
      path,
      messageKey: '"Not" requires one condition.',
    })
  }
  if (
    (condition.kind === 'all' || condition.kind === 'any') &&
    condition.children.length !== 2
  ) {
    issues.push({
      path,
      messageKey:
        '"All conditions" and "Any condition" require two conditions.',
    })
  }
  condition.children.forEach((child, index) => {
    issues.push(...conditionIssues(child, scope, [...path, 'children', index]))
  })
  return issues
}

function treeSize(condition: Condition, depth: number) {
  if (condition.kind === 'compare') {
    return { nodes: 1, tooDeep: depth > RULE_POLICY_LIMITS.maxDepth }
  }
  let nodes = 1
  let tooDeep = depth > RULE_POLICY_LIMITS.maxDepth
  for (const child of condition.children) {
    const size = treeSize(child, depth + 1)
    nodes += size.nodes
    tooDeep = tooDeep || size.tooDeep
  }
  return { nodes, tooDeep }
}

function actionIssues(action: Rule['actions'][number], scope: Scope) {
  if (action.kind === 'challenge' && scope === 'oauth_register') {
    return 'OAuth registration does not support "challenge".'
  }
  return null
}

function ruleIssues(rule: Rule): SchemaIssue[] {
  const issues: SchemaIssue[] = []
  const size = treeSize(rule.when, 1)
  if (size.tooDeep) {
    issues.push({
      path: ['when'],
      messageKey: 'Conditions may be nested at most five levels.',
    })
  }
  if (size.nodes > RULE_POLICY_LIMITS.maxConditionNodes) {
    issues.push({
      path: ['when'],
      messageKey: 'A rule may use at most 32 condition blocks.',
    })
  }
  issues.push(...conditionIssues(rule.when, rule.scope, ['when']))
  if (
    rule.actions.some((action) => action.kind === 'reject') &&
    rule.actions.length > 1
  ) {
    issues.push({
      path: ['actions'],
      messageKey: '"Reject request" must be the only action.',
    })
  }
  const kinds = new Set<string>()
  rule.actions.forEach((action, index) => {
    if (kinds.has(action.kind)) {
      issues.push({
        path: ['actions', index],
        messageKey: 'Actions within a rule must be unique.',
      })
    }
    kinds.add(action.kind)
    const issue = actionIssues(action, rule.scope)
    if (issue) issues.push({ path: ['actions', index], messageKey: issue })
  })
  return issues
}

const conditionSchema: z.ZodType<Condition> = z.discriminatedUnion(
  'kind',
  [
    z.strictObject(
      {
        kind: z.literal('compare'),
        field: z.enum(FIELD_NAMES, 'Unknown condition field.'),
        op: z.enum(
          [...TEXT_OPERATORS, ...NUMBER_OPERATORS, 'in_cidr'],
          'Unsupported operator.'
        ),
        value: z.union(
          [z.string(), z.number(), z.boolean()],
          'Invalid condition value.'
        ),
      },
      'Unrecognized property in the rule configuration.'
    ),
    z.strictObject(
      {
        kind: z.enum(['all', 'any', 'not'], 'Unknown condition block.'),
        children: z.array(
          z.lazy(() => conditionSchema),
          'Invalid condition group.'
        ),
      },
      'Unrecognized property in the rule configuration.'
    ),
  ],
  'Unknown condition block.'
)

const actionSchema: z.ZodType<Rule['actions'][number]> = z.discriminatedUnion(
  'kind',
  [
    z.strictObject(
      {
        kind: z.enum(
          ['reject', 'challenge', 'deny_invitation'],
          'Invalid action.'
        ),
        score: z.literal(0, 'Invalid action.').optional(),
      },
      'Unrecognized property in the rule configuration.'
    ),
    z.strictObject(
      {
        kind: z.literal('score', 'Invalid action.'),
        score: z
          .number('Risk points must be between 1 and 100.')
          .int('Risk points must be between 1 and 100.')
          .min(1, 'Risk points must be between 1 and 100.')
          .max(
            RULE_POLICY_LIMITS.maxScore,
            'Risk points must be between 1 and 100.'
          ),
      },
      'Unrecognized property in the rule configuration.'
    ),
  ],
  'Invalid action.'
)

const ruleSchema = z
  .strictObject(
    {
      id: z
        .string('Invalid rule id.')
        .regex(/^[a-z0-9_-]+$/, 'Invalid rule id.')
        .min(1, 'Invalid rule id.')
        .max(RULE_POLICY_LIMITS.maxIdLength, 'Invalid rule id.'),
      name: z
        .string('Enter a rule name.')
        .refine((name) => name.trim().length > 0, 'Enter a rule name.')
        .refine(
          (name) => [...name].length <= RULE_POLICY_LIMITS.maxNameLength,
          'A rule name may contain at most 80 characters.'
        ),
      enabled: z.boolean('Expected true or false.'),
      scope: z.enum(
        ['register', 'verification', 'oauth_register'],
        'Invalid event.'
      ),
      when: conditionSchema,
      actions: z
        .array(actionSchema, 'Invalid action.')
        .min(1, 'Connect at least one action to every event.')
        .max(
          RULE_POLICY_LIMITS.maxActions,
          'Use at most four actions per rule.'
        ),
    },
    'Unrecognized property in the rule configuration.'
  )
  .superRefine((rule, ctx) => {
    for (const issue of ruleIssues(rule)) {
      ctx.addIssue({
        code: 'custom',
        message: issue.messageKey,
        path: issue.path,
      })
    }
  })

const rulePolicySchema: z.ZodType<RulePolicy> = z
  .strictObject(
    {
      version: z.literal(1, 'Unsupported rule version.'),
      enabled: z.boolean('Expected true or false.'),
      mode: z.enum(['monitor', 'enforce'], 'Invalid mode.'),
      rules: z
        .array(ruleSchema, 'Invalid rule.')
        .max(
          RULE_POLICY_LIMITS.maxRules,
          'A maximum of 50 rules is supported.'
        ),
    },
    'Unrecognized property in the rule configuration.'
  )
  .superRefine((policy, ctx) => {
    const seen = new Set<string>()
    policy.rules.forEach((rule, index) => {
      if (seen.has(rule.id)) {
        ctx.addIssue({
          code: 'custom',
          message: 'Rule ids must be unique.',
          path: ['rules', index, 'id'],
        })
      }
      seen.add(rule.id)
    })
  })

function formatIssuePath(path: readonly PropertyKey[]): string {
  return path.reduce<string>((text, segment) => {
    if (typeof segment === 'number') return `${text}[${segment}]`
    return text ? `${text}.${String(segment)}` : String(segment)
  }, '')
}

/**
 * Parses rule code into the same policy the block editor produces. The server
 * stays the final validator when a policy is saved or tested; this only keeps
 * the editor from rebuilding blocks from text it cannot represent.
 */
export function parseRulePolicy(text: string): RulePolicyParseResult {
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch {
    return { issue: { path: '', messageKey: 'Invalid JSON' } }
  }
  const result = rulePolicySchema.safeParse(json)
  if (result.success) return { policy: result.data }
  const issue = result.error.issues[0]
  return {
    issue: {
      path: formatIssuePath(issue.path),
      messageKey: issue.message,
    },
  }
}

export function formatRulePolicy(policy: RulePolicy): string {
  return `${JSON.stringify(policy, null, 2)}\n`
}
