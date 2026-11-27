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
import { AlertCircle } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { JsonCodeEditor } from '@/components/json-code-editor'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'

import type { RulePolicyIssue } from './lib/rule-policy-schema'

interface Props {
  value: string
  issue: RulePolicyIssue | null
  disabled: boolean
  onChange: (value: string) => void
}

/** The rules as protocol JSON. Block positions are not part of the code. */
export function RuleCodePanel(props: Props) {
  const { t } = useTranslation()
  return (
    <div className='space-y-2'>
      <JsonCodeEditor
        value={props.value}
        onChange={props.onChange}
        disabled={props.disabled}
        ariaLabel={t('Rule code')}
        aria-invalid={Boolean(props.issue)}
        aria-describedby='custom-rules-code-hint'
        heightClassName='h-[560px] min-h-[420px] max-h-[40rem]'
      />
      <p id='custom-rules-code-hint' className='text-muted-foreground text-xs'>
        {t(
          'The code holds the rules only. Block positions are kept when switching back to the canvas.'
        )}
      </p>
      {props.issue && (
        <Alert variant='destructive'>
          <AlertCircle />
          <AlertTitle>
            {props.issue.path
              ? t('Invalid rule code at {{path}}', { path: props.issue.path })
              : t('Invalid JSON')}
          </AlertTitle>
          <AlertDescription className='font-mono text-xs break-all'>
            {props.issue.message}
          </AlertDescription>
        </Alert>
      )}
    </div>
  )
}
