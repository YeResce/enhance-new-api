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
import type { Rule } from './types'

// Templates are drafts only. They are not published until the administrator saves.
export function customRuleTemplate(
  kind: 'device' | 'email' | 'script',
  id: string,
  name: string
): Rule {
  const base = { id, name, enabled: true, scope: 'register' as const }
  if (kind === 'email') {
    return {
      ...base,
      when: {
        kind: 'compare',
        field: 'email_domain',
        op: 'eq',
        value: 'example.invalid',
      },
      actions: [{ kind: 'reject' }],
    }
  }
  if (kind === 'script') {
    return {
      ...base,
      when: {
        kind: 'any',
        children: [
          {
            kind: 'compare',
            field: 'user_agent',
            op: 'contains',
            value: 'python-requests',
          },
          {
            kind: 'compare',
            field: 'user_agent',
            op: 'prefix',
            value: 'curl/',
          },
        ],
      },
      actions: [{ kind: 'challenge' }],
    }
  }
  return {
    ...base,
    when: {
      kind: 'all',
      children: [
        { kind: 'compare', field: 'device_seen', op: 'eq', value: true },
        {
          kind: 'compare',
          field: 'subnet_registrations_1h',
          op: 'gte',
          value: 5,
        },
      ],
    },
    actions: [{ kind: 'deny_invitation' }],
  }
}
