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
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import {
  getIdentityVerificationStatus,
  submitIdentityVerification,
  type IdentityVerificationInput,
  type IdentityVerificationResult,
} from '../api'

export const identityVerificationQueryKey = ['identity-verification'] as const

export function useIdentityVerification(required = false) {
  const queryClient = useQueryClient()
  const query = useQuery({
    queryKey: required
      ? [...identityVerificationQueryKey, 'required']
      : identityVerificationQueryKey,
    queryFn: getIdentityVerificationStatus,
    staleTime: 60 * 1000,
    meta: { errorToast: false },
  })
  const mutation = useMutation<
    IdentityVerificationResult,
    Error,
    IdentityVerificationInput
  >({
    mutationFn: submitIdentityVerification,
    meta: { errorToast: false },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: identityVerificationQueryKey,
        refetchType: required ? 'none' : 'active',
      })
    },
  })

  return {
    status: query.data,
    loading: query.isLoading,
    error: query.error,
    refetch: query.refetch,
    submit: mutation.mutateAsync,
    submitting: mutation.isPending,
  }
}
