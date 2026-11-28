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
import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { Dialog } from '@/components/dialog'
import { StatusBadge } from '@/components/status-badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { TitledCard } from '@/components/ui/titled-card'
import { Textarea } from '@/components/ui/textarea'
import { formatQuota } from '@/lib/format'
import { handleServerError } from '@/lib/handle-server-error'
import {
  createAdminTeamPlan,
  getAdminTeamPlans,
  patchAdminTeamPlanStatus,
  updateAdminTeamPlan,
  type AdminTeamPlan,
} from '../api'

const emptyPlan: Partial<AdminTeamPlan> = {
  title: '',
  subtitle: '',
  price_per_seat: 0,
  quota_per_seat: 0,
  min_seats: 1,
  max_seats: 0,
  shared_pool_enabled: false,
  group_ratios: '{"default": 1}',
  allowed_models: '',
  release_threshold: 1000000,
  max_keys_per_member: 20,
  sort_order: 0,
}

// TeamPlansAdmin manages the team plan catalog (§9.3, §10.1 团队套餐).
export function TeamPlansAdmin() {
  const { t } = useTranslation()
  const [plans, setPlans] = useState<AdminTeamPlan[]>([])
  const [editing, setEditing] = useState<Partial<AdminTeamPlan> | null>(null)
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    try {
      const res = await getAdminTeamPlans()
      if (res.success) setPlans(res.data || [])
    } catch (error) {
      handleServerError(error)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const handleSave = async () => {
    if (!editing) return
    setSaving(true)
    try {
      const res = editing.id
        ? await updateAdminTeamPlan(editing.id, editing)
        : await createAdminTeamPlan(editing)
      if (res.success) {
        toast.success(t('Saved successfully'))
        setEditing(null)
        await load()
      } else {
        handleServerError(res, t('Save failed'))
      }
    } catch (error) {
      handleServerError(error, t('Save failed'))
    } finally {
      setSaving(false)
    }
  }

  const handleToggle = async (plan: AdminTeamPlan) => {
    try {
      const res = await patchAdminTeamPlanStatus(plan.id, !plan.enabled)
      if (res.success) await load()
      else handleServerError(res, t('Update failed'))
    } catch (error) {
      handleServerError(error, t('Update failed'))
    }
  }

  return (
    <TitledCard
      title={t('Team Plans')}
      description={t(
        'Absolute group ratios apply to team keys; configure them carefully'
      )}
      icon={<span />}
      disableHoverEffect
      contentClassName='space-y-4'
    >
      <div className='flex justify-end'>
        <Button size='sm' onClick={() => setEditing({ ...emptyPlan })}>
          {t('Create Team Plan')}
        </Button>
      </div>
      <div className='overflow-x-auto'>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('Name')}</TableHead>
              <TableHead>{t('Per-seat price')}</TableHead>
              <TableHead>{t('Per-seat quota')}</TableHead>
              <TableHead>{t('Shared quota pool')}</TableHead>
              <TableHead>{t('Status')}</TableHead>
              <TableHead className='text-right'>{t('Actions')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {plans.map((plan) => (
              <TableRow key={plan.id}>
                <TableCell className='font-medium'>{plan.title}</TableCell>
                <TableCell>${Number(plan.price_per_seat).toFixed(2)}</TableCell>
                <TableCell>{formatQuota(plan.quota_per_seat)}</TableCell>
                <TableCell>
                  {plan.shared_pool_enabled ? t('Yes') : t('No')}
                </TableCell>
                <TableCell>
                  <StatusBadge
                    label={plan.enabled ? t('ENABLED') : t('DISABLED')}
                    variant={plan.enabled ? 'success' : 'neutral'}
                    copyable={false}
                  />
                </TableCell>
                <TableCell className='text-right'>
                  <div className='flex justify-end gap-2'>
                    <Button
                      size='sm'
                      variant='outline'
                      onClick={() => void handleToggle(plan)}
                    >
                      {plan.enabled ? t('Disable') : t('Enable')}
                    </Button>
                    <Button size='sm' onClick={() => setEditing(plan)}>
                      {t('Edit')}
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <Dialog
        open={!!editing}
        onOpenChange={(open) => {
          if (!open) setEditing(null)
        }}
        title={editing?.id ? t('Edit Team Plan') : t('Create Team Plan')}
        contentClassName='sm:max-w-lg'
        contentHeight='auto'
        bodyClassName='space-y-3'
      >
        {editing && (
          <>
            <div className='space-y-1'>
              <Label htmlFor='plan-title'>{t('Name')}</Label>
              <Input
                id='plan-title'
                value={editing.title || ''}
                maxLength={128}
                onChange={(e) =>
                  setEditing({ ...editing, title: e.target.value })
                }
              />
            </div>
            <div className='grid grid-cols-2 gap-3'>
              <div className='space-y-1'>
                <Label htmlFor='plan-price'>{t('Per-seat price')} (USD)</Label>
                <Input
                  id='plan-price'
                  type='number'
                  step='0.01'
                  value={editing.price_per_seat ?? 0}
                  onChange={(e) =>
                    setEditing({
                      ...editing,
                      price_per_seat: Number(e.target.value) || 0,
                    })
                  }
                />
              </div>
              <div className='space-y-1'>
                <Label htmlFor='plan-quota'>{t('Per-seat quota')}</Label>
                <Input
                  id='plan-quota'
                  type='number'
                  value={editing.quota_per_seat ?? 0}
                  onChange={(e) =>
                    setEditing({
                      ...editing,
                      quota_per_seat: Number(e.target.value) || 0,
                    })
                  }
                />
              </div>
              <div className='space-y-1'>
                <Label htmlFor='plan-min'>{t('Min seats')}</Label>
                <Input
                  id='plan-min'
                  type='number'
                  value={editing.min_seats ?? 1}
                  onChange={(e) =>
                    setEditing({ ...editing, min_seats: Number(e.target.value) || 1 })
                  }
                />
              </div>
              <div className='space-y-1'>
                <Label htmlFor='plan-max'>{t('Max seats')}</Label>
                <Input
                  id='plan-max'
                  type='number'
                  value={editing.max_seats ?? 0}
                  onChange={(e) =>
                    setEditing({ ...editing, max_seats: Number(e.target.value) || 0 })
                  }
                />
              </div>
            </div>
            <div className='space-y-1'>
              <Label htmlFor='plan-groups'>{t('Group ratios')} (JSON)</Label>
              <Textarea
                id='plan-groups'
                rows={3}
                className='font-mono text-xs'
                value={editing.group_ratios || ''}
                onChange={(e) =>
                  setEditing({ ...editing, group_ratios: e.target.value })
                }
              />
            </div>
            <div className='space-y-1'>
              <Label htmlFor='plan-models'>{t('Allowed models')} (JSON)</Label>
              <Textarea
                id='plan-models'
                rows={2}
                className='font-mono text-xs'
                placeholder='["gpt-4o", "claude-*"]'
                value={editing.allowed_models || ''}
                onChange={(e) =>
                  setEditing({ ...editing, allowed_models: e.target.value })
                }
              />
            </div>
            <div className='flex items-center gap-3'>
              <Switch
                checked={!!editing.shared_pool_enabled}
                onCheckedChange={(v) =>
                  setEditing({ ...editing, shared_pool_enabled: v })
                }
              />
              <Label>{t('Shared quota pool')}</Label>
            </div>
            <Button className='w-full' disabled={saving} onClick={() => void handleSave()}>
              {saving ? t('Processing') : t('Save')}
            </Button>
          </>
        )}
      </Dialog>
    </TitledCard>
  )
}
