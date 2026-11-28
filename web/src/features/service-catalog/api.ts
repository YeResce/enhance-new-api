import { api } from '@/lib/api'

import type { ApiResponse, ServiceCatalog } from './types'

export async function getServiceCatalog(): Promise<
  ApiResponse<ServiceCatalog>
> {
  const response = await api.get('/api/service-catalog')
  return response.data
}
