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
import { useQuery } from '@tanstack/react-query'
import { Search, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { StaticDataTable } from '@/components/data-table/static/static-data-table'
import { staticDataTableClassNames } from '@/components/data-table/static/static-data-table-classnames'
import { MultiSelect } from '@/components/multi-select'
import { Button } from '@/components/ui/button'
import { ComboboxInput } from '@/components/ui/combobox-input'
import { Input } from '@/components/ui/input'
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from '@/components/ui/input-group'
import { Label } from '@/components/ui/label'
import { getModels } from '@/features/models/api'
import type { Model } from '@/features/models/types'
import { safeJsonParse } from '@/features/system-settings/utils/json-parser'
import { requireServerSuccess } from '@/lib/server-error-message'

type TeamPlanAccessFieldsProps = {
  availableGroups: string[]
  groupStatus: 'error' | 'success' | 'pending'
  groupRatios: Record<string, string>
  invalidRatios: string[]
  onRatiosChange: (ratios: Record<string, string>) => void
  allowedModels?: string
  onModelsChange: (models: string) => void
}

async function loadTeamPlanModels(): Promise<Model[]> {
  const pageSize = 100
  const firstPage = requireServerSuccess(
    await getModels({ include_channel_models: true, p: 1, page_size: pageSize })
  ).data
  const models = [...(firstPage?.items ?? [])]
  const total = firstPage?.total ?? models.length

  for (let page = 2; page <= Math.ceil(total / pageSize); page += 1) {
    const result = requireServerSuccess(
      await getModels({
        include_channel_models: true,
        p: page,
        page_size: pageSize,
      })
    )
    models.push(...(result.data?.items ?? []))
  }

  return models
}

export function TeamPlanAccessFields(props: TeamPlanAccessFieldsProps) {
  const { t } = useTranslation()
  const [groupSearch, setGroupSearch] = useState('')
  const groupEntries = Object.entries(props.groupRatios)
  const modelQuery = useQuery({
    queryKey: ['team-plan-models'],
    queryFn: loadTeamPlanModels,
    enabled: groupEntries.length > 0,
    meta: { errorToast: false },
  })

  const search = groupSearch.trim().toLowerCase()
  const visibleGroups = groupEntries.filter(([name]) =>
    name.toLowerCase().includes(search)
  )
  const modelNames = new Set<string>()
  for (const model of modelQuery.data ?? []) {
    if (
      model.name_rule === 0 &&
      model.enable_groups?.some((group) =>
        Object.hasOwn(props.groupRatios, group)
      )
    ) {
      modelNames.add(model.model_name)
    }
  }
  const modelOptions = [...modelNames]
    .sort((left, right) => left.localeCompare(right))
    .map((name) => ({ label: name, value: name }))
  const selectedModels = useMemo(() => {
    const parsed = safeJsonParse<unknown>(props.allowedModels, {
      fallback: [],
      silent: true,
    })
    if (!Array.isArray(parsed)) return []
    return [
      ...new Set(
        parsed.filter((model): model is string => typeof model === 'string')
      ),
    ]
  }, [props.allowedModels])

  return (
    <div className='space-y-4'>
      <section className='space-y-3'>
        <div className='flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between'>
          <h3 className='text-sm font-medium'>{t('Group ratios')}</h3>
          <ComboboxInput
            options={props.availableGroups
              .filter((group) => !Object.hasOwn(props.groupRatios, group))
              .sort((left, right) => left.localeCompare(right))
              .map((group) => ({ value: group, label: group }))}
            value=''
            onValueChange={(group) => {
              if (!group) return
              props.onRatiosChange({ ...props.groupRatios, [group]: '1' })
            }}
            placeholder={t('Select a group')}
            emptyText={t('No results found')}
            disabled={props.availableGroups.length === 0}
            aria-label={t('Select a group')}
            className='sm:max-w-56'
          />
        </div>
        {props.groupStatus === 'pending' && (
          <p className='text-muted-foreground text-sm'>{t('Loading...')}</p>
        )}
        {props.groupStatus === 'error' && (
          <p role='alert' className='text-destructive text-sm'>
            {t('Unable to load groups')}
          </p>
        )}
        <InputGroup className='max-w-sm'>
          <InputGroupAddon>
            <Search aria-hidden='true' />
          </InputGroupAddon>
          <InputGroupInput
            value={groupSearch}
            onChange={(event) => setGroupSearch(event.target.value)}
            aria-label={t('Search group names...')}
            placeholder={t('Search group names...')}
          />
        </InputGroup>
        <StaticDataTable
          headerRowClassName={staticDataTableClassNames.mutedHeaderRow}
          tableProps={{ 'aria-label': t('Group ratios') }}
          data={visibleGroups}
          getRowKey={([name]) => name}
          emptyContent={
            search ? t('No groups match your search') : t('Select a group')
          }
          emptyClassName='text-muted-foreground h-16 text-sm'
          columns={[
            {
              id: 'group',
              header: t('Group name'),
              cell: ([name]) => (
                <Input readOnly value={name} aria-label={t('Group name')} />
              ),
            },
            {
              id: 'ratio',
              header: t('Ratio'),
              className: 'w-28',
              cell: ([name, ratio]) => (
                <Input
                  type='number'
                  min={0}
                  step='any'
                  value={ratio}
                  aria-label={`${t('Ratio')} ${name}`}
                  aria-invalid={props.invalidRatios.includes(name) || undefined}
                  onChange={(event) =>
                    props.onRatiosChange({
                      ...props.groupRatios,
                      [name]: event.target.value,
                    })
                  }
                />
              ),
            },
            {
              id: 'actions',
              header: '',
              className: 'w-12',
              cell: ([name]) => (
                <Button
                  type='button'
                  variant='ghost'
                  size='icon-sm'
                  aria-label={t('Remove {{group}}', { group: name })}
                  onClick={() => {
                    const nextGroups = Object.fromEntries(
                      groupEntries.filter(([group]) => group !== name)
                    )
                    props.onRatiosChange(nextGroups)
                  }}
                >
                  <Trash2 aria-hidden='true' className='h-4 w-4' />
                </Button>
              ),
            },
          ]}
        />
        {props.invalidRatios.length > 0 && (
          <p role='alert' className='text-destructive text-sm'>
            {t('Billing values must be finite and non-negative.')}
          </p>
        )}
      </section>

      <section className='space-y-2'>
        <Label htmlFor='plan-models'>{t('Allowed models')}</Label>
        {modelQuery.isPending && groupEntries.length > 0 && (
          <p className='text-muted-foreground text-sm'>{t('Loading...')}</p>
        )}
        {modelQuery.isError && groupEntries.length > 0 && (
          <p role='alert' className='text-destructive text-sm'>
            {t('Failed to load models')}
          </p>
        )}
        <MultiSelect
          id='plan-models'
          options={modelOptions}
          selected={selectedModels}
          onChange={(models) => props.onModelsChange(JSON.stringify(models))}
          placeholder={t('Select models (empty for allow all)')}
          emptyText={t('No available models')}
          disabled={groupEntries.length > 0 && !modelQuery.data}
        />
      </section>
    </div>
  )
}
