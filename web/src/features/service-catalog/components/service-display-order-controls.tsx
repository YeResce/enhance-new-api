import { ArrowDown, ArrowUp, Plus, X } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'

import { getServiceDisplayFieldKeys } from '../lib/display-config'
import type {
  ServiceDisplayBlock,
  ServiceDisplayConfig,
  ServiceKind,
} from '../types'

interface FieldOrderProps {
  kind: ServiceKind
  fields: string[]
  onChange: (fields: string[]) => void
}

const fieldLabelKeys: Record<string, string> = {
  quota: 'Plan quota',
  duration: 'Validity period',
  reset_period: 'Quota reset period',
  quota_per_seat: 'Per-seat quota',
  duration_months: 'Duration',
  min_seats: 'Minimum seats',
  max_seats: 'Maximum seats',
  shared_pool: 'Shared quota',
}

export function ServiceDisplayFieldOrder(props: FieldOrderProps) {
  const { t } = useTranslation()
  const availableFields = getServiceDisplayFieldKeys(props.kind)

  const toggleField = (field: string, checked: boolean) => {
    const next = checked
      ? [...props.fields, field]
      : props.fields.filter((item) => item !== field)
    props.onChange(next)
  }

  const moveField = (index: number, offset: number) => {
    const target = index + offset
    if (target < 0 || target >= props.fields.length) return
    const next = [...props.fields]
    const [field] = next.splice(index, 1)
    next.splice(target, 0, field)
    props.onChange(next)
  }

  return (
    <div className='space-y-2'>
      <Label>{t('Visible fields and order')}</Label>
      <div className='space-y-1.5'>
        {availableFields.map((field) => {
          const selectedIndex = props.fields.indexOf(field)
          return (
            <div
              key={field}
              className='flex min-h-9 items-center gap-2 border-b pb-1'
            >
              <Checkbox
                checked={selectedIndex >= 0}
                onCheckedChange={(checked) =>
                  toggleField(field, checked === true)
                }
                aria-label={t(fieldLabelKeys[field])}
              />
              <span className='min-w-0 flex-1 text-sm'>
                {t(fieldLabelKeys[field])}
              </span>
              {selectedIndex >= 0 && (
                <span className='text-muted-foreground text-xs'>
                  {selectedIndex + 1}
                </span>
              )}
              <Button
                type='button'
                variant='ghost'
                size='icon-sm'
                aria-label={`${t('Move up')}: ${t(fieldLabelKeys[field])}`}
                disabled={selectedIndex <= 0}
                onClick={() => moveField(selectedIndex, -1)}
              >
                <ArrowUp className='size-3.5' />
              </Button>
              <Button
                type='button'
                variant='ghost'
                size='icon-sm'
                aria-label={`${t('Move down')}: ${t(fieldLabelKeys[field])}`}
                disabled={
                  selectedIndex < 0 || selectedIndex === props.fields.length - 1
                }
                onClick={() => moveField(selectedIndex, 1)}
              >
                <ArrowDown className='size-3.5' />
              </Button>
            </div>
          )
        })}
      </div>
    </div>
  )
}

interface BlockOrderProps {
  config: ServiceDisplayConfig
  onChange: (blocks: ServiceDisplayBlock[]) => void
}

function blockLabel(block: ServiceDisplayBlock, t: (key: string) => string) {
  if (block.type === 'field') {
    return `${t('Field')}: ${t(fieldLabelKeys[block.field || ''] || 'Field')}`
  }
  const labelKeys: Record<string, string> = {
    title: 'Service title',
    description: 'Description',
    badge: 'Badge',
    highlights: 'Highlights',
    fields: 'Visible fields',
  }
  return t(labelKeys[block.type] || 'Field')
}

function blockFromOption(option: string): ServiceDisplayBlock {
  if (option.startsWith('field:')) {
    return { type: 'field', field: option.slice('field:'.length) }
  }
  return { type: option as Exclude<ServiceDisplayBlock['type'], 'field'> }
}

export function ServiceDisplayBlockOrder(props: BlockOrderProps) {
  const { t } = useTranslation()
  const [newBlock, setNewBlock] = useState('')
  const fieldOptions = props.config.fields.map((field) => `field:${field}`)
  const blockOptions = [
    'title',
    'description',
    'badge',
    'highlights',
    'fields',
    ...fieldOptions,
  ]

  const moveBlock = (index: number, offset: number) => {
    const target = index + offset
    if (target < 0 || target >= props.config.blocks.length) return
    const next = [...props.config.blocks]
    const [block] = next.splice(index, 1)
    next.splice(target, 0, block)
    props.onChange(next)
  }

  const addBlock = () => {
    if (!newBlock) return
    const block = blockFromOption(newBlock)
    if (
      props.config.blocks.some(
        (existing) =>
          existing.type === block.type && existing.field === block.field
      )
    ) {
      return
    }
    props.onChange([...props.config.blocks, block])
    setNewBlock('')
  }

  return (
    <div className='space-y-2'>
      <Label>{t('Template blocks')}</Label>
      <div className='space-y-1.5'>
        {props.config.blocks.map((block, index) => (
          <div
            key={`${block.type}-${block.field || ''}`}
            className='flex min-h-9 items-center gap-2 border-b pb-1'
          >
            <span className='min-w-0 flex-1 text-sm'>
              {blockLabel(block, t)}
            </span>
            <Button
              type='button'
              variant='ghost'
              size='icon-sm'
              aria-label={`${t('Move up')}: ${blockLabel(block, t)}`}
              disabled={index === 0}
              onClick={() => moveBlock(index, -1)}
            >
              <ArrowUp className='size-3.5' />
            </Button>
            <Button
              type='button'
              variant='ghost'
              size='icon-sm'
              aria-label={`${t('Move down')}: ${blockLabel(block, t)}`}
              disabled={index === props.config.blocks.length - 1}
              onClick={() => moveBlock(index, 1)}
            >
              <ArrowDown className='size-3.5' />
            </Button>
            <Button
              type='button'
              variant='ghost'
              size='icon-sm'
              aria-label={`${t('Remove')}: ${blockLabel(block, t)}`}
              onClick={() =>
                props.onChange(
                  props.config.blocks.filter(
                    (_, blockIndex) => blockIndex !== index
                  )
                )
              }
            >
              <X className='size-3.5' />
            </Button>
          </div>
        ))}
      </div>
      <div className='flex gap-2'>
        <Select
          items={blockOptions.map((option) => ({
            value: option,
            label: blockLabel(blockFromOption(option), t),
          }))}
          onValueChange={(value) => setNewBlock(value || '')}
          value={newBlock}
        >
          <SelectTrigger className='min-w-0 flex-1'>
            <SelectValue placeholder={t('Select block')} />
          </SelectTrigger>
          <SelectContent alignItemWithTrigger={false}>
            <SelectGroup>
              {blockOptions.map((option) => {
                return (
                  <SelectItem key={option} value={option}>
                    {blockLabel(blockFromOption(option), t)}
                  </SelectItem>
                )
              })}
            </SelectGroup>
          </SelectContent>
        </Select>
        <Button
          type='button'
          variant='outline'
          size='icon'
          aria-label={t('Add block')}
          disabled={!newBlock || props.config.blocks.length >= 16}
          onClick={addBlock}
        >
          <Plus className='size-4' />
        </Button>
      </div>
    </div>
  )
}
