export type ServiceKind = 'personal' | 'team'
export type ServiceDisplayMode = 'preset' | 'preset_custom' | 'custom_template'
export type ServiceDisplayStyle = 'standard' | 'compact' | 'recommended'
export type ServiceDisplayTheme = 'default' | 'green' | 'coral'

export interface ApiResponse<T = unknown> {
  success: boolean
  message?: string
  data?: T
}

export interface ServiceDisplayBlock {
  type: 'title' | 'description' | 'badge' | 'highlights' | 'fields' | 'field'
  field?: string
}

export interface ServiceDisplayConfig {
  mode: ServiceDisplayMode
  style: ServiceDisplayStyle
  theme: ServiceDisplayTheme
  popular: boolean
  usage_reference_price: number
  description: string
  badge: string
  highlights: string[]
  fields: string[]
  blocks: ServiceDisplayBlock[]
}

export interface ServiceDisplayField {
  key: string
  label: string
  value: string
}

export interface PublicPersonalSubscription {
  id: number
  title: string
  subtitle: string
  price_amount: number
  currency: string
  duration_unit: 'year' | 'month' | 'day' | 'hour' | 'custom'
  duration_value: number
  custom_seconds: number
  total_amount: number
  quota_reset_period: 'never' | 'daily' | 'weekly' | 'monthly' | 'custom'
  quota_reset_custom_seconds: number
  display_config: ServiceDisplayConfig
}

export interface PublicTeamService {
  id: number
  title: string
  subtitle: string
  price_per_seat: number
  quota_per_seat: number
  duration_months: number
  min_seats: number
  max_seats: number
  shared_pool_enabled: boolean
  display_config: ServiceDisplayConfig
}

export interface ServiceCatalog {
  personal_subscriptions: PublicPersonalSubscription[]
  team_services: PublicTeamService[]
  marketing_display?: SubscriptionMarketingDisplayConfig
}

export type SubscriptionMarketingModule = 'savings' | 'highlights'

export interface SubscriptionMarketingDisplayConfig {
  enabled: boolean
  modules: SubscriptionMarketingModule[]
}

export interface ServiceDisplaySample {
  title: string
  subtitle: string
  price: string
  terms: string
  fields: ServiceDisplayField[]
  priceAmount?: number
  unlimited?: boolean
}
