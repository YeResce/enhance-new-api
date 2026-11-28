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
import { useTranslation } from 'react-i18next'

import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'

import type { RulePolicy } from './lib/rule-policy-schema'

interface Props {
  enabled: boolean
  mode: RulePolicy['mode']
  disabled: boolean
  onEnabledChange: (enabled: boolean) => void
  onModeChange: (mode: RulePolicy['mode']) => void
}

/** Switch and mode of the whole rule set. Code mode shows them read-only. */
export function RulePolicyControls(props: Props) {
  const { t } = useTranslation()
  return (
    <div className='space-y-2'>
      <div className='flex flex-wrap items-center gap-3'>
        <Label htmlFor='custom-rules-enabled'>{t('Enable custom rules')}</Label>
        <Switch
          id='custom-rules-enabled'
          checked={props.enabled}
          disabled={props.disabled}
          onCheckedChange={props.onEnabledChange}
        />
        <Label htmlFor='custom-rules-mode'>{t('Mode')}</Label>
        <Select
          value={props.mode}
          disabled={props.disabled}
          onValueChange={(value) => {
            if (value === 'monitor' || value === 'enforce') {
              props.onModeChange(value)
            }
          }}
        >
          <SelectTrigger id='custom-rules-mode' className='w-44'>
            <SelectValue>
              {props.mode === 'monitor'
                ? t('Observe only')
                : t('Enforce rules')}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value='monitor'>{t('Observe only')}</SelectItem>
            <SelectItem value='enforce'>{t('Enforce rules')}</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <p className='text-muted-foreground text-xs'>
        {props.mode === 'monitor'
          ? t('Observation records matches without executing custom actions.')
          : t('Enforcement applies matching actions to new requests.')}
      </p>
    </div>
  )
}
