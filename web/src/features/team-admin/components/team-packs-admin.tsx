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

import { ConfirmDialog } from '@/components/confirm-dialog'
import { DataTablePage, useDataTable } from '@/components/data-table'
import {
  sideDrawerContentClassName,
  sideDrawerFooterClassName,
  sideDrawerFormClassName,
  sideDrawerHeaderClassName,
} from '@/components/drawer-layout'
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
import { formatQuota } from '@/lib/format'
import { handleServerError } from '@/lib/handle-server-error'

import {
  createAdminTeamPack,
  deleteAdminTeamPack,
  getAdminTeamPacks,
  updateAdminTeamPack,
  type AdminTeamPack,
} from '../api'

const emptyPack: Partial<AdminTeamPack> = {
  name: '',
  description: '',
  price: 0,
  quota: 0,
  sort_order: 0,
}

// TeamPacksAdmin manages the add-on pack catalog (§9.3, §10.1 加量包).
export type TeamPacksAdminHandle = {
  openCreateDrawer: () => void
}

function TeamPacksAdminContent(
  _props: object,
  ref: ForwardedRef<TeamPacksAdminHandle>
) {
  const { t } = useTranslation()
  const [packs, setPacks] = useState<AdminTeamPack[]>([])
  const [editing, setEditing] = useState<Partial<AdminTeamPack> | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<AdminTeamPack | null>(null)
  const [saving, setSaving] = useState(false)
  const [loading, setLoading] = useState(true)

  useImperativeHandle(
    ref,
    () => ({
      openCreateDrawer: () => setEditing({ ...emptyPack }),
    }),
    []
  )

  const load = useCallback(async () => {
    try {
      const res = await getAdminTeamPacks()
      if (res.success) {
        setPacks(res.data || [])
      } else {
        handleServerError(res, t('Failed to load add-on packs'))
      }
    } catch (error) {
      handleServerError(error, t('Failed to load add-on packs'))
    } finally {
      setLoading(false)
    }
  }, [t])

  useEffect(() => {
    void load()
  }, [load])

  const columns = useMemo<ColumnDef<AdminTeamPack>[]>(
    () => [
      {
        accessorKey: 'name',
        header: t('Name'),
        meta: { mobileTitle: true },
        cell: ({ row }) => (
          <span className='font-medium'>{row.original.name}</span>
        ),
      },
      {
        accessorKey: 'price',
        header: t('Amount'),
        cell: ({ row }) => `$${Number(row.original.price).toFixed(2)}`,
      },
      {
        accessorKey: 'quota',
        header: t('Quota'),
        cell: ({ row }) => formatQuota(row.original.quota),
      },
      {
        id: 'actions',
        header: t('Actions'),
        cell: ({ row }) => (
          <div className='flex justify-end gap-2'>
            <Button
              size='sm'
              variant='outline'
              onClick={() => setEditing(row.original)}
            >
              {t('Edit')}
            </Button>
            <Button
              size='sm'
              variant='destructive'
              onClick={() => setDeleteTarget(row.original)}
            >
              {t('Delete')}
            </Button>
          </div>
        ),
        meta: { pinned: 'right' },
      },
    ],
    [t]
  )
  const { table } = useDataTable({ data: packs, columns })

  const handleSave = async () => {
    if (!editing) return
    setSaving(true)
    try {
      const res = editing.id
        ? await updateAdminTeamPack(editing.id, editing)
        : await createAdminTeamPack(editing)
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

  const handleDelete = async () => {
    if (!deleteTarget) return
    try {
      const res = await deleteAdminTeamPack(deleteTarget.id)
      if (res.success) {
        toast.success(t('Pack deleted'))
        setDeleteTarget(null)
        await load()
      } else {
        handleServerError(res, t('Delete failed'))
      }
    } catch (error) {
      handleServerError(error, t('Delete failed'))
    }
  }

  return (
    <>
      <DataTablePage
        table={table}
        columns={columns}
        isLoading={loading}
        emptyTitle={t('No add-on packs available')}
        emptyDescription={t(
          'Create add-on packs to make them available for purchase'
        )}
        skeletonKeyPrefix='team-add-on-packs'
        applyHeaderSize
      />
      <Sheet
        open={!!editing}
        onOpenChange={(open) => {
          if (!open) setEditing(null)
        }}
      >
        <SheetContent className={sideDrawerContentClassName('sm:max-w-md')}>
          <SheetHeader className={sideDrawerHeaderClassName()}>
            <SheetTitle>
              {editing?.id ? t('Edit Pack') : t('Create Pack')}
            </SheetTitle>
          </SheetHeader>
          {editing && (
            <>
              <div className={sideDrawerFormClassName('gap-4')}>
                <div className='space-y-1'>
                  <Label htmlFor='pack-name'>{t('Name')}</Label>
                  <Input
                    id='pack-name'
                    value={editing.name || ''}
                    maxLength={128}
                    onChange={(e) =>
                      setEditing({ ...editing, name: e.target.value })
                    }
                  />
                </div>
                <div className='grid grid-cols-1 gap-3 sm:grid-cols-2'>
                  <div className='space-y-1'>
                    <Label htmlFor='pack-price'>{t('Amount')} (USD)</Label>
                    <Input
                      id='pack-price'
                      type='number'
                      step='0.01'
                      value={editing.price ?? 0}
                      onChange={(e) =>
                        setEditing({
                          ...editing,
                          price: Number(e.target.value) || 0,
                        })
                      }
                    />
                  </div>
                  <div className='space-y-1'>
                    <Label htmlFor='pack-quota'>{t('Quota')}</Label>
                    <Input
                      id='pack-quota'
                      type='number'
                      value={editing.quota ?? 0}
                      onChange={(e) =>
                        setEditing({
                          ...editing,
                          quota: Number(e.target.value) || 0,
                        })
                      }
                    />
                  </div>
                </div>
              </div>
              <SheetFooter className={sideDrawerFooterClassName()}>
                <SheetClose render={<Button variant='outline' />}>
                  {t('Close')}
                </SheetClose>
                <Button disabled={saving} onClick={() => void handleSave()}>
                  {saving ? t('Processing') : t('Save')}
                </Button>
              </SheetFooter>
            </>
          )}
        </SheetContent>
      </Sheet>

      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null)
        }}
        title={t('Delete pack')}
        desc={t('The pack will no longer be purchasable')}
        confirmText={t('Delete')}
        handleConfirm={() => void handleDelete()}
      />
    </>
  )
}

export const TeamPacksAdmin = forwardRef(TeamPacksAdminContent)
