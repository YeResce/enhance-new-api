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

import { Badge } from '@/components/ui/badge'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { cn } from '@/lib/utils'

export type DocsEndpointRow = {
  method: string
  path: string
  protocol: string
  description: string
  streaming?: boolean
}

type DocsEndpointTableProps = {
  rows: DocsEndpointRow[]
}

const methodClasses: Record<string, string> = {
  GET: 'border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300',
  POST: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  DELETE: 'border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300',
}

export function DocsEndpointTable(props: DocsEndpointTableProps) {
  const { t } = useTranslation()

  return (
    <div className='border-border overflow-hidden rounded-lg border'>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className='w-20'>{t('Method')}</TableHead>
            <TableHead>{t('Endpoint')}</TableHead>
            <TableHead className='w-32'>{t('Protocol')}</TableHead>
            <TableHead>{t('Description')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {props.rows.map((row) => (
            <TableRow key={`${row.method}:${row.path}`}>
              <TableCell>
                <Badge
                  variant='outline'
                  className={cn(
                    'font-mono text-xs',
                    methodClasses[row.method] ?? ''
                  )}
                >
                  {row.method}
                </Badge>
              </TableCell>
              <TableCell className='font-mono text-xs whitespace-nowrap'>
                {row.path}
              </TableCell>
              <TableCell className='text-muted-foreground text-xs'>
                {row.protocol}
              </TableCell>
              <TableCell className='text-muted-foreground'>
                {row.description}
                {row.streaming ? (
                  <Badge variant='secondary' className='ml-2 text-[11px]'>
                    {t('Streaming')}
                  </Badge>
                ) : null}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}
