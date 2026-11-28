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
import { Link } from '@tanstack/react-router'
import { Copy, TerminalSquare } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { fetchTokenKey } from '@/features/keys/api'
import { useCopyToClipboard } from '@/hooks/use-copy-to-clipboard'
import { handleServerError } from '@/lib/handle-server-error'

import { buildCurlCommand } from '../../lib/setup-guide'
import type { SetupRequestExample } from './setup-guide-types'

export function SetupRequestPreview(props: { example: SetupRequestExample }) {
  const { t } = useTranslation()
  const [isCopying, setIsCopying] = useState(false)
  const { copyToClipboard } = useCopyToClipboard({ notify: false })
  const previewCurl = buildCurlCommand({
    endpoint: props.example.endpoint,
    apiKey: props.example.displayKey,
    model: props.example.model,
  })

  const handleCopyRequest = async () => {
    if (!props.example.keyId || isCopying) return

    setIsCopying(true)
    try {
      const result = await fetchTokenKey(props.example.keyId)
      const key = result.success && result.data?.key ? result.data.key : ''
      if (!key) {
        handleServerError(result, t('Failed to copy to clipboard'))
        return
      }

      const copied = await copyToClipboard(
        buildCurlCommand({
          endpoint: props.example.endpoint,
          apiKey: `sk-${key}`,
          model: props.example.model,
        })
      )
      if (copied) {
        toast.success(t('Copied to clipboard'))
      } else {
        toast.error(t('Failed to copy to clipboard'))
      }
    } catch (error) {
      handleServerError(error, t('Failed to copy to clipboard'))
    } finally {
      setIsCopying(false)
    }
  }

  let action: ReactNode
  if (props.example.ready) {
    action = (
      <Button
        variant='outline'
        size='xs'
        disabled={isCopying}
        onClick={handleCopyRequest}
        aria-label={t('Copy ready-to-run curl')}
      >
        <Copy data-icon='inline-start' />
        {isCopying ? t('Loading') : t('Copy')}
      </Button>
    )
  } else if (props.example.loading) {
    // No "create a key" call to action before the queries resolve.
    action = <Skeleton className='h-7 w-28 rounded-md' />
  } else {
    action = (
      <Button variant='outline' size='xs' render={<Link to='/keys' />}>
        {t('Create API Key')}
      </Button>
    )
  }

  return (
    <div className='flex min-w-0 flex-col gap-2'>
      <div className='flex items-center justify-between gap-2'>
        <span className='flex min-w-0 items-center gap-1.5'>
          <TerminalSquare
            className='text-muted-foreground size-3.5 shrink-0'
            aria-hidden='true'
          />
          <span className='text-foreground truncate text-xs font-semibold'>
            {t('First API request')}
          </span>
        </span>
        {action}
      </div>

      <div className='bg-muted text-muted-foreground max-h-40 min-w-0 overflow-auto rounded-md border p-2.5 font-mono text-[11px] leading-relaxed'>
        <pre className='whitespace-pre'>{previewCurl}</pre>
      </div>

      <div className='text-muted-foreground truncate text-xs'>
        {props.example.ready
          ? `${props.example.keyName} · ${props.example.model}`
          : t('Create an API key to unlock the real request')}
      </div>
    </div>
  )
}
