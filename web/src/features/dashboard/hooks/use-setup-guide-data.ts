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
import {
  BookOpen,
  CreditCard,
  FileText,
  KeyRound,
  RadioTower,
  ShieldCheck,
  TerminalSquare,
  Timer,
} from 'lucide-react'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'

import { getApiKeys } from '@/features/keys/api'
import type { ApiKey } from '@/features/keys/types'
import { getUserModels } from '@/lib/api'
import { requireServerSuccess } from '@/lib/server-error-message'

import type {
  SetupQuickAction,
  SetupRequestExample,
  SetupSignal,
  SetupStep,
} from '../components/overview/setup-guide-types'
import {
  formatDisplayKey,
  getPreferredKey,
  normalizeEndpoint,
} from '../lib/setup-guide'
import { useApiInfo } from './use-status-data'

export interface SetupGuideData {
  steps: SetupStep[]
  quickActions: SetupQuickAction[]
  signals: SetupSignal[]
  example: SetupRequestExample
  /** True while the keys or models query has not resolved yet. */
  statusPending: boolean
  completedStepCount: number
  setupComplete: boolean
  statusReady: boolean
}

/**
 * Data behind the onboarding guide: which first steps are done, the quick
 * actions, the health signals and a ready-to-run request example.
 */
export function useSetupGuideData(props: {
  isAdmin: boolean
  requestCount: number
  remainQuota: number
  usedQuota: number
  hasUser: boolean
}): SetupGuideData {
  const { t } = useTranslation()
  const { items: apiInfoItems } = useApiInfo()

  const apiKeysQuery = useQuery({
    queryKey: ['dashboard', 'overview', 'api-keys'],
    queryFn: async () => {
      const result = requireServerSuccess(await getApiKeys({ p: 1, size: 10 }))
      return result.success ? (result.data?.items ?? []) : []
    },
    staleTime: 60 * 1000,
  })

  const modelsQuery = useQuery({
    queryKey: ['dashboard', 'overview', 'user-models'],
    queryFn: async () => {
      const result = requireServerSuccess(await getUserModels())
      return result.success ? (result.data ?? []) : []
    },
    staleTime: 5 * 60 * 1000,
  })

  const statusPending = apiKeysQuery.isPending || modelsQuery.isPending

  const steps = useMemo<SetupStep[]>(() => {
    const preferredKey: ApiKey | null = getPreferredKey(apiKeysQuery.data ?? [])

    return [
      {
        title: t('Create API Key'),
        description: t('Create a key for your app or service'),
        to: '/keys',
        icon: KeyRound,
        completed: Boolean(preferredKey),
      },
      {
        title: t('Add credits'),
        description: t('Keep enough balance before production traffic'),
        to: '/wallet',
        icon: CreditCard,
        completed: props.remainQuota > 0 || props.usedQuota > 0,
      },
      {
        title: t('Send a request'),
        description: t('Verify routing with Playground or your client'),
        to: '/playground',
        icon: TerminalSquare,
        completed: props.requestCount > 0,
      },
    ]
  }, [
    apiKeysQuery.data,
    props.remainQuota,
    props.requestCount,
    props.usedQuota,
    t,
  ])

  const quickActions = useMemo<SetupQuickAction[]>(() => {
    const actions: SetupQuickAction[] = [
      { title: t('API Keys'), to: '/keys', icon: KeyRound },
      { title: t('Usage Logs'), to: '/usage-logs', icon: FileText },
      { title: t('Pricing'), to: '/pricing', icon: BookOpen },
    ]
    if (props.isAdmin) {
      actions.splice(1, 0, {
        title: t('Channels'),
        to: '/channels',
        icon: RadioTower,
      })
    }
    return actions
  }, [props.isAdmin, t])

  const signals = useMemo<SetupSignal[]>(
    () => [
      {
        label: t('Route active'),
        value: apiInfoItems.length > 0 ? t('Online') : t('Current domain'),
        icon: RadioTower,
        tone: 'info',
      },
      {
        label: t('Auth configured'),
        value: getPreferredKey(apiKeysQuery.data ?? [])
          ? t('Secured')
          : t('Needs API key'),
        icon: ShieldCheck,
        tone: 'success',
      },
      {
        label: t('Model selected'),
        value: modelsQuery.data?.[0] ?? '',
        icon: Timer,
        tone: 'chart-4',
        loading: modelsQuery.isPending,
      },
    ],
    [
      apiInfoItems.length,
      apiKeysQuery.data,
      modelsQuery.data,
      modelsQuery.isPending,
      t,
    ]
  )

  const example = useMemo<SetupRequestExample>(() => {
    const preferredKey = getPreferredKey(apiKeysQuery.data ?? [])
    const endpoint = normalizeEndpoint(apiInfoItems[0]?.url)
    const model = modelsQuery.data?.[0] ?? 'gpt-4o-mini'

    return {
      endpoint,
      model,
      keyName: preferredKey?.name ?? t('No API key yet'),
      keyId: preferredKey?.id,
      displayKey: preferredKey
        ? formatDisplayKey(`sk-${preferredKey.key}`)
        : 'sk-...',
      ready: Boolean(preferredKey?.id && model),
      loading: statusPending,
    }
  }, [apiInfoItems, apiKeysQuery.data, modelsQuery.data, statusPending, t])

  const completedStepCount = steps.filter((step) => step.completed).length

  return {
    steps,
    quickActions,
    signals,
    example,
    statusPending,
    completedStepCount,
    setupComplete: completedStepCount === steps.length,
    statusReady: apiKeysQuery.isFetched && props.hasUser,
  }
}
