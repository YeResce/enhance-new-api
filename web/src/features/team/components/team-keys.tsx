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
import { CopyButton } from '@/components/copy-button'
import { StatusBadge } from '@/components/status-badge'
import { Button } from '@/components/ui/button'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { TitledCard } from '@/components/ui/titled-card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { handleServerError } from '@/lib/handle-server-error'

import { createTeamToken, listTeamTokens, revealTeamToken, revokeTeamToken } from '../api'
import type { TeamSelfData, TeamToken } from '../types'

interface Props {
  self: TeamSelfData
}

// TeamKeys renders the team key list (§10.2 密钥): managers create keys for
// members and see masked keys; the owning member can reveal their plaintext.
export function TeamKeys(props: Props) {
  const { t } = useTranslation()
  const [tokens, setTokens] = useState<TeamToken[]>([])
  const [managed, setManaged] = useState(false)
  const [loading, setLoading] = useState(true)
  const [createOpen, setCreateOpen] = useState(false)
  const [name, setName] = useState('')
  const [ownerUserId, setOwnerUserId] = useState(0)
  const [revealed, setRevealed] = useState<{ id: number; key: string } | null>(
    null
  )
  const [revokeTarget, setRevokeTarget] = useState<TeamToken | null>(null)

  const isManager =
    props.self.member?.role === 'owner' ||
    (props.self.member?.capabilities ?? []).includes('manage_keys')

  const load = useCallback(async () => {
    try {
      const res = await listTeamTokens()
      if (res.success && res.data) {
        setTokens(res.data.items || [])
        setManaged(res.data.managed)
      }
    } catch (error) {
      handleServerError(error)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const handleCreate = async () => {
    if (!name.trim() || !ownerUserId) return
    try {
      const res = await createTeamToken({
        name: name.trim(),
        owner_user_id: ownerUserId,
        group: props.self.seat ? 'default' : 'default',
      })
      if (res.success && res.data) {
        toast.success(t('Team key created'))
        setCreateOpen(false)
        setName('')
        setRevealed({ id: res.data.token.id, key: res.data.key })
        await load()
      } else {
        handleServerError(res, t('Failed to create team key'))
      }
    } catch (error) {
      handleServerError(error, t('Failed to create team key'))
    }
  }

  const handleReveal = async (token: TeamToken) => {
    try {
      const res = await revealTeamToken(token.id)
      if (res.success && res.data) {
        setRevealed({ id: token.id, key: res.data.key })
      } else {
        handleServerError(res, t('Only the owning member can view the full key'))
      }
    } catch (error) {
      handleServerError(error, t('Only the owning member can view the full key'))
    }
  }

  const handleRevoke = async () => {
    if (!revokeTarget) return
    try {
      const res = await revokeTeamToken(revokeTarget.id)
      if (res.success) {
        toast.success(t('Team key revoked'))
        setRevokeTarget(null)
        await load()
      } else {
        handleServerError(res, t('Failed to revoke team key'))
      }
    } catch (error) {
      handleServerError(error, t('Failed to revoke team key'))
    }
  }

  return (
    <TitledCard
      title={t('Team Keys')}
      description={t(
        'Team keys bill the team quota; plaintext is visible to the owning member only'
      )}
      icon={<span />}
      disableHoverEffect
      contentClassName='space-y-4'
    >
      {isManager && (
        <div className='flex justify-end'>
          <Button
            size='sm'
            onClick={() => {
              setOwnerUserId(props.self.member?.user_id || 0)
              setCreateOpen(true)
            }}
          >
            {t('Create Team Key')}
          </Button>
        </div>
      )}

      {!loading && tokens.length === 0 ? (
        <p className='text-muted-foreground py-6 text-center text-sm'>
          {t('No team keys yet')}
        </p>
      ) : (
        <div className='overflow-x-auto'>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('Name')}</TableHead>
                <TableHead>{t('Key')}</TableHead>
                <TableHead>{t('Status')}</TableHead>
                <TableHead>{t('Owner ID')}</TableHead>
                <TableHead className='text-right'>{t('Actions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {tokens.map((token) => (
                <TableRow key={token.id}>
                  <TableCell className='font-medium'>{token.name}</TableCell>
                  <TableCell className='font-mono text-xs'>
                    {token.key}
                  </TableCell>
                  <TableCell>
                    <StatusBadge
                      label={token.status === 1 ? t('ENABLED') : t('DISABLED')}
                      variant={token.status === 1 ? 'success' : 'neutral'}
                      copyable={false}
                    />
                  </TableCell>
                  <TableCell>{token.user_id}</TableCell>
                  <TableCell className='text-right'>
                    <div className='flex justify-end gap-2'>
                      {!managed || token.user_id === props.self.member?.user_id ? (
                        <Button
                          size='sm'
                          variant='outline'
                          onClick={() => void handleReveal(token)}
                        >
                          {t('View Key')}
                        </Button>
                      ) : null}
                      <Button
                        size='sm'
                        variant='destructive'
                        onClick={() => setRevokeTarget(token)}
                      >
                        {t('Revoke')}
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <Dialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        title={t('Create Team Key')}
        contentClassName='sm:max-w-sm'
        contentHeight='auto'
        bodyClassName='space-y-4'
      >
        <div className='space-y-2'>
          <Label htmlFor='token-name'>{t('Name')}</Label>
          <Input
            id='token-name'
            value={name}
            maxLength={50}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <div className='space-y-2'>
          <Label htmlFor='token-owner'>{t('Owner user ID')}</Label>
          <Input
            id='token-owner'
            type='number'
            value={ownerUserId || ''}
            onChange={(e) => setOwnerUserId(Number(e.target.value) || 0)}
          />
        </div>
        <Button className='w-full' onClick={() => void handleCreate()}>
          {t('Create')}
        </Button>
      </Dialog>

      <Dialog
        open={!!revealed}
        onOpenChange={(open) => {
          if (!open) setRevealed(null)
        }}
        title={t('Team Key')}
        contentClassName='sm:max-w-md'
        contentHeight='auto'
        bodyClassName='space-y-4'
      >
        <p className='text-muted-foreground text-xs'>
          {t('Copy it now; it can be revealed again by the owning member')}
        </p>
        <div className='bg-muted/50 flex items-center gap-2 rounded-lg border p-3'>
          <code className='flex-1 overflow-x-auto font-mono text-xs break-all'>
            {revealed?.key}
          </code>
          {revealed && <CopyButton value={revealed.key} />}
        </div>
      </Dialog>

      <ConfirmDialog
        open={!!revokeTarget}
        onOpenChange={(open) => {
          if (!open) setRevokeTarget(null)
        }}
        title={t('Revoke team key')}
        desc={t('The key stops working immediately')}
        confirmText={t('Revoke')}
        handleConfirm={() => void handleRevoke()}
      />
    </TitledCard>
  )
}
