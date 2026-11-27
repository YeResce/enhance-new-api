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
import { Shapes } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { EmptyState } from '@/components/empty-state'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'

import { describeActions, describeCondition, useRuleLabels } from './labels'
import type { Rule } from './types'

interface Props {
  rules: Rule[]
  onHighlight: (id: string) => void
}

/** Plain-language mirror of the blocks, with a way back to each rule on the canvas. */
export function RuleSummaryList(props: Props) {
  const { t } = useTranslation()
  const labels = useRuleLabels()
  if (props.rules.length === 0) {
    return (
      <EmptyState
        icon={Shapes}
        bordered
        title={t('No rules yet')}
        description={t(
          'Start from a template or drag an event block onto the canvas.'
        )}
      />
    )
  }
  return (
    <ul className='space-y-2'>
      {props.rules.map((rule) => (
        <li key={rule.id}>
          <Card>
            <CardHeader>
              <CardTitle className='text-sm'>
                {rule.name} · {labels.scopes[rule.scope]} ·{' '}
                {rule.enabled ? t('Enabled') : t('Disabled')}
              </CardTitle>
              <CardAction>
                <Button
                  size='sm'
                  variant='ghost'
                  onClick={() => props.onHighlight(rule.id)}
                >
                  {t('Show blocks')}
                </Button>
              </CardAction>
            </CardHeader>
            <CardContent className='text-sm'>
              <p>{describeCondition(rule.when, labels)}</p>
              <p>→ {describeActions(rule.actions, labels)}</p>
            </CardContent>
          </Card>
        </li>
      ))}
    </ul>
  )
}
