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
export type Scope = 'register' | 'verification' | 'oauth_register'
export type FieldName =
  | 'ip'
  | 'ip_prefix'
  | 'user_agent'
  | 'email_domain'
  | 'fingerprint'
  | 'fingerprint_present'
  | 'device_seen'
  | 'mailbox_registered'
  | 'honeypot_filled'
  | 'subnet_registrations_1h'
  | 'verification_age_seconds'
  | 'builtin_score'
export type Operator =
  | 'eq'
  | 'neq'
  | 'contains'
  | 'prefix'
  | 'suffix'
  | 'regex'
  | 'in_cidr'
  | 'gt'
  | 'gte'
  | 'lt'
  | 'lte'
export type Condition =
  | {
      kind: 'compare'
      field: FieldName
      op: Operator
      value: string | number | boolean
    }
  | { kind: 'all' | 'any' | 'not'; children: Condition[] }
export type Action =
  | { kind: 'reject' | 'challenge' | 'deny_invitation' }
  | { kind: 'score'; score: number }
export interface Rule {
  id: string
  name: string
  enabled: boolean
  scope: Scope
  when: Condition
  actions: Action[]
}
export interface RuleDocument {
  policy: {
    version: 1
    enabled: boolean
    mode: 'monitor' | 'enforce'
    rules: Rule[]
  }
  layout: Record<string, { x: number; y: number }>
}
export interface RuleState {
  document: RuleDocument
  revision: string
  load_error: boolean
}
export interface ConditionResult {
  path: string
  kind: Condition['kind']
  field?: FieldName
  matched: boolean
  available: boolean
  children?: ConditionResult[]
}
export interface RuleResult {
  id: string
  name: string
  matched: boolean
  condition: ConditionResult
  actions: Action[]
}
export interface PreviewResult {
  mode: 'monitor' | 'enforce'
  reject: boolean
  challenge: boolean
  deny_invitation: boolean
  added_score: number
  rules: RuleResult[]
}
/** Rules and canvas positions read from the workspace. */
export interface RuleSet {
  rules: Rule[]
  layout: RuleDocument['layout']
}
export interface WorkspaceDraft extends RuleSet {
  error?: string
  /** Whether the workspace can still undo or redo the last block edit. */
  canUndo: boolean
  canRedo: boolean
}
