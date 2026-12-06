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
import type { ColumnDef } from '@tanstack/react-table'
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useState,
  type ForwardedRef,
} from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { DataTablePage, useDataTable } from '@/components/data-table'
import {
  sideDrawerContentClassName,
  sideDrawerFooterClassName,
  sideDrawerFormClassName,
  sideDrawerHeaderClassName,
} from '@/components/drawer-layout'
import { StatusBadge } from '@/components/status-badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { Switch } from '@/components/ui/switch'
import { ServiceDisplayEditor } from '@/features/service-catalog/components/service-display-editor'
import { defaultServiceDisplayConfig } from '@/features/service-catalog/lib/display-config'
import { safeJsonParse } from '@/features/system-settings/utils/json-parser'
import { getGroups } from '@/features/users/api'
import { toIntlLocale } from '@/i18n/languages'
import { formatBillingCurrencyFromUSD } from '@/lib/currency'
import { formatQuota } from '@/lib/format'
import { handleServerError } from '@/lib/handle-server-error'
import { requireServerSuccess } from '@/lib/server-error-message'

import {
  createAdminTeamPlan,
  getAdminTeamPlans,
  patchAdminTeamPlanStatus,
  updateAdminTeamPlan,
  type AdminTeamPlan,
} from '../api'
import { TeamPlanAccessFields } from './team-plan-access-fields'

const emptyPlan: Partial<AdminTeamPlan> = {
  title: '',
  subtitle: '',
  display_config: JSON.stringify(defaultServiceDisplayConfig('team')),
  price_per_seat: 0,
  quota_per_seat: 0,
  min_seats: 1,
  max_seats: 0,
  shared_pool_enabled: false,
  allowed_models: '',
  release_threshold: 1000000,
  max_keys_per_member: 20,
  sort_order: 0,
}

// TeamPlansAdmin manages the team plan catalog (§9.3, §10.1 团队套餐).
export type TeamPlansAdminHandle = {
  openCreateDrawer: () => void
}

function TeamPlansAdminContent(
  _props: object,
  ref: ForwardedRef<TeamPlansAdminHandle>
) {
  const { t, i18n } = useTranslation()
  const [plans, setPlans] = useState<AdminTeamPlan[]>([])
  const [editing, setEditing] = useState<Partial<AdminTeamPlan> | null>(null)
  const [saving, setSaving] = useState(false)
  const [loading, setLoading] = useState(true)
  const [ratioDraft, setRatioDraft] = useState<Record<string, string> | null>(
    null
  )

  const groups = useQuery({
    queryKey: ['groups'],
    queryFn: async () => requireServerSuccess(await getGroups()),
    enabled: editing !== null,
    meta: { errorToast: false },
  })
  const availableGroups = groups.data?.data ?? []
  const savedRatios = useMemo(() => {
    const parsed = safeJsonParse(editing?.group_ratios, { silent: true })
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {}
    }
    return Object.fromEntries(
      Object.entries(parsed).map(([group, ratio]) => [
        group,
        ratio === null ? '0' : String(ratio),
      ])
    )
  }, [editing?.group_ratios])
  const defaultRatios: Record<string, string> = availableGroups.includes(
    'default'
  )
    ? { default: '1' }
    : {}
  const groupRatios = ratioDraft ?? (editing?.id ? savedRatios : defaultRatios)
  const invalidRatios = Object.entries(groupRatios)
    .filter(([, ratio]) => {
      const value = Number(ratio)
      return ratio.trim() === '' || !Number.isFinite(value) || value < 0
    })
    .map(([name]) => name)
  const canSave =
    !!editing && invalidRatios.length === 0 && (!!editing.id || !!groups.data)

  useImperativeHandle(
    ref,
    () => ({
      openCreateDrawer: () => {
        setRatioDraft(null)
        setEditing({ ...emptyPlan })
      },
    }),
    []
  )

  const load = useCallback(async () => {
    try {
      const res = await getAdminTeamPlans()
      if (res.success) {
        setPlans(res.data || [])
      } else {
        handleServerError(res, t('Failed to load subscription services'))
      }
    } catch (error) {
      handleServerError(error, t('Failed to load subscription services'))
    } finally {
      setLoading(false)
    }
  }, [t])

  useEffect(() => {
    void load()
  }, [load])

  const handleToggle = useCallback(
    async (plan: AdminTeamPlan) => {
      try {
        const res = await patchAdminTeamPlanStatus(plan.id, !plan.enabled)
        if (res.success) await load()
        else handleServerError(res, t('Update failed'))
      } catch (error) {
        handleServerError(error, t('Update failed'))
      }
    },
    [load, t]
  )

  const columns = useMemo<ColumnDef<AdminTeamPlan>[]>(
    () => [
      {
        accessorKey: 'title',
        header: t('Name'),
        meta: { mobileTitle: true },
        cell: ({ row }) => (
          <span className='font-medium'>{row.original.title}</span>
        ),
      },
      {
        accessorKey: 'price_per_seat',
        header: t('Per-seat price'),
        cell: ({ row }) => `$${Number(row.original.price_per_seat).toFixed(2)}`,
      },
      {
        accessorKey: 'quota_per_seat',
        header: t('Per-seat quota'),
        cell: ({ row }) => formatQuota(row.original.quota_per_seat),
      },
      {
        accessorKey: 'shared_pool_enabled',
        header: t('Shared quota pool'),
        cell: ({ row }) =>
          row.original.shared_pool_enabled ? t('Yes') : t('No'),
      },
      {
        accessorKey: 'enabled',
        header: t('Status'),
        cell: ({ row }) => (
          <StatusBadge
            label={row.original.enabled ? t('ENABLED') : t('DISABLED')}
            variant={row.original.enabled ? 'success' : 'neutral'}
            copyable={false}
          />
        ),
      },
      {
        id: 'actions',
        header: t('Actions'),
        cell: ({ row }) => (
          <div className='flex justify-end gap-2'>
            <Button
              size='sm'
              variant='outline'
              onClick={() => void handleToggle(row.original)}
            >
              {row.original.enabled ? t('Disable') : t('Enable')}
            </Button>
            <Button
              size='sm'
              onClick={() => {
                setRatioDraft(null)
                setEditing(row.original)
              }}
            >
              {t('Edit')}
            </Button>
          </div>
        ),
        meta: { pinned: 'right' },
      },
    ],
    [handleToggle, t]
  )
  const { table } = useDataTable({ data: plans, columns })
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)

  const displaySample = editing
    ? {
        title: editing.title || t('Name'),
        subtitle: editing.subtitle || '',
        price: formatBillingCurrencyFromUSD(
          Number(editing.price_per_seat || 0),
          { locale }
        ),
        terms: `${editing.duration_months || 1} ${t('months')} · ${t('seat')}`,
        priceAmount: Number(editing.price_per_seat || 0),
        unlimited: Number(editing.quota_per_seat || 0) <= 0,
        fields: [
          {
            key: 'quota_per_seat',
            label: t('Per-seat quota'),
            value: formatQuota(editing.quota_per_seat || 0),
          },
          {
            key: 'duration_months',
            label: t('Duration'),
            value: `${editing.duration_months || 1} ${t('months')}`,
          },
          {
            key: 'min_seats',
            label: t('Minimum seats'),
            value: String(editing.min_seats || 1),
          },
          {
            key: 'max_seats',
            label: t('Maximum seats'),
            value:
              (editing.max_seats || 0) > 0
                ? String(editing.max_seats)
                : t('Unlimited'),
          },
          {
            key: 'shared_pool',
            label: t('Shared quota'),
            value: editing.shared_pool_enabled
              ? t('Shared quota pool')
              : t('Independent seat quota'),
          },
        ],
      }
    : null

  const handleSave = async () => {
    if (!editing || !canSave) return
    const payload = { ...editing }
    if (!editing.id || ratioDraft !== null) {
      payload.group_ratios = JSON.stringify(
        Object.fromEntries(
          Object.entries(groupRatios).map(([group, ratio]) => [
            group,
            Number(ratio),
          ])
        )
      )
    }
    setSaving(true)
    try {
      const res = editing.id
        ? await updateAdminTeamPlan(editing.id, payload)
        : await createAdminTeamPlan(payload)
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

  return (
    <>
      <DataTablePage
        table={table}
        columns={columns}
        isLoading={loading}
        emptyTitle={t('No subscription services available')}
        emptyDescription={t(
          'Subscription services have not been published yet'
        )}
        skeletonKeyPrefix='team-subscription-services'
        applyHeaderSize
      />
      <Sheet
        open={!!editing}
        onOpenChange={(open) => {
          if (!open) setEditing(null)
        }}
      >
        <SheetContent className={sideDrawerContentClassName('sm:max-w-2xl')}>
          <SheetHeader className={sideDrawerHeaderClassName()}>
            <SheetTitle>
              {editing?.id
                ? t('Edit Subscription Service')
                : t('Create Subscription Service')}
            </SheetTitle>
          </SheetHeader>
          {editing && (
            <>
              <div className={sideDrawerFormClassName('gap-4')}>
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
                <div className='grid grid-cols-1 gap-3 sm:grid-cols-2'>
                  <div className='space-y-1'>
                    <Label htmlFor='plan-price'>
                      {t('Per-seat price')} (USD)
                    </Label>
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
                        setEditing({
                          ...editing,
                          min_seats: Number(e.target.value) || 1,
                        })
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
                        setEditing({
                          ...editing,
                          max_seats: Number(e.target.value) || 0,
                        })
                      }
                    />
                  </div>
                </div>
                <TeamPlanAccessFields
                  availableGroups={availableGroups}
                  groupStatus={groups.status}
                  groupRatios={groupRatios}
                  invalidRatios={invalidRatios}
                  onRatiosChange={setRatioDraft}
                  allowedModels={editing.allowed_models}
                  onModelsChange={(allowed_models) =>
                    setEditing({ ...editing, allowed_models })
                  }
                />
                <div className='flex items-center gap-3'>
                  <Switch
                    checked={!!editing.shared_pool_enabled}
                    onCheckedChange={(v) =>
                      setEditing({ ...editing, shared_pool_enabled: v })
                    }
                  />
                  <Label>{t('Shared quota pool')}</Label>
                </div>
                {displaySample && (
                  <div className='space-y-3 border-t pt-3'>
                    <h3 className='text-sm font-medium'>
                      {t('Service display')}
                    </h3>
                    <ServiceDisplayEditor
                      kind='team'
                      value={editing.display_config}
                      onChange={(display_config) =>
                        setEditing({ ...editing, display_config })
                      }
                      sample={displaySample}
                    />
                  </div>
                )}
              </div>
              <SheetFooter className={sideDrawerFooterClassName()}>
                <SheetClose render={<Button variant='outline' />}>
                  {t('Close')}
                </SheetClose>
                <Button
                  disabled={saving || !canSave}
                  onClick={() => void handleSave()}
                >
                  {saving ? t('Processing') : t('Save')}
                </Button>
              </SheetFooter>
            </>
          )}
        </SheetContent>
      </Sheet>
    </>
  )
}

export const TeamPlansAdmin = forwardRef(TeamPlansAdminContent)
