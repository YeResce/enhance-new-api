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

export type DocsFieldRow = {
  name: string
  type: string
  required?: boolean
  description: string
}

type DocsFieldTableProps = {
  rows: DocsFieldRow[]
}

export function DocsFieldTable(props: DocsFieldTableProps) {
  const { t } = useTranslation()

  return (
    <div className='border-border overflow-hidden rounded-lg border'>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className='w-48'>{t('Field')}</TableHead>
            <TableHead className='w-28'>{t('Type')}</TableHead>
            <TableHead>{t('Description')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {props.rows.map((row) => (
            <TableRow key={row.name}>
              <TableCell className='align-top'>
                <code className='font-mono text-xs font-medium'>
                  {row.name}
                </code>
                {row.required ? (
                  <Badge
                    variant='outline'
                    className='ml-2 border-rose-500/40 text-[11px] text-rose-600 dark:text-rose-400'
                  >
                    {t('required')}
                  </Badge>
                ) : null}
              </TableCell>
              <TableCell className='text-muted-foreground align-top font-mono text-xs'>
                {row.type}
              </TableCell>
              <TableCell className='text-muted-foreground align-top'>
                {row.description}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}
