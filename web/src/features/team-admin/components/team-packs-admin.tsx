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

import { ConfirmDialog } from '@/components/confirm-dialog'
import { Dialog } from '@/components/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { TitledCard } from '@/components/ui/titled-card'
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
export function TeamPacksAdmin() {
  const { t } = useTranslation()
  const [packs, setPacks] = useState<AdminTeamPack[]>([])
  const [editing, setEditing] = useState<Partial<AdminTeamPack> | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<AdminTeamPack | null>(null)
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    try {
      const res = await getAdminTeamPacks()
      if (res.success) setPacks(res.data || [])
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
    <TitledCard
      title={t('Add-on Packs')}
      description={t('Add-on packs are permanent and non-refundable')}
      icon={<span />}
      disableHoverEffect
      contentClassName='space-y-4'
    >
      <div className='flex justify-end'>
        <Button size='sm' onClick={() => setEditing({ ...emptyPack })}>
          {t('Create Pack')}
        </Button>
      </div>
      <div className='overflow-x-auto'>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('Name')}</TableHead>
              <TableHead>{t('Amount')}</TableHead>
              <TableHead>{t('Quota')}</TableHead>
              <TableHead className='text-right'>{t('Actions')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {packs.map((pack) => (
              <TableRow key={pack.id}>
                <TableCell className='font-medium'>{pack.name}</TableCell>
                <TableCell>${Number(pack.price).toFixed(2)}</TableCell>
                <TableCell>{formatQuota(pack.quota)}</TableCell>
                <TableCell className='text-right'>
                  <div className='flex justify-end gap-2'>
                    <Button
                      size='sm'
                      variant='outline'
                      onClick={() => setEditing(pack)}
                    >
                      {t('Edit')}
                    </Button>
                    <Button
                      size='sm'
                      variant='destructive'
                      onClick={() => setDeleteTarget(pack)}
                    >
                      {t('Delete')}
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
        title={editing?.id ? t('Edit Pack') : t('Create Pack')}
        contentClassName='sm:max-w-sm'
        contentHeight='auto'
        bodyClassName='space-y-3'
      >
        {editing && (
          <>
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
            <div className='grid grid-cols-2 gap-3'>
              <div className='space-y-1'>
                <Label htmlFor='pack-price'>{t('Amount')} (USD)</Label>
                <Input
                  id='pack-price'
                  type='number'
                  step='0.01'
                  value={editing.price ?? 0}
                  onChange={(e) =>
                    setEditing({ ...editing, price: Number(e.target.value) || 0 })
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
                    setEditing({ ...editing, quota: Number(e.target.value) || 0 })
                  }
                />
              </div>
            </div>
            <Button className='w-full' disabled={saving} onClick={() => void handleSave()}>
              {saving ? t('Processing') : t('Save')}
            </Button>
          </>
        )}
      </Dialog>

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
    </TitledCard>
  )
}
