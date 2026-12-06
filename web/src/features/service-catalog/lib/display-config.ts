import type {
  ServiceDisplayBlock,
  ServiceDisplayConfig,
  ServiceKind,
} from '../types'

const DEFAULT_FIELDS: Record<ServiceKind, string[]> = {
  personal: ['quota', 'duration', 'reset_period'],
  team: [
    'quota_per_seat',
    'duration_months',
    'min_seats',
    'max_seats',
    'shared_pool',
  ],
}

const DEFAULT_BLOCKS: ServiceDisplayBlock[] = [
  { type: 'title' },
  { type: 'description' },
  { type: 'badge' },
  { type: 'highlights' },
  { type: 'fields' },
]

export function defaultServiceDisplayConfig(
  kind: ServiceKind
): ServiceDisplayConfig {
  return {
    mode: 'preset',
    style: 'standard',
    theme: 'default',
    popular: false,
    usage_reference_price: 0,
    description: '',
    badge: '',
    highlights: [],
    fields: [...DEFAULT_FIELDS[kind]],
    blocks: DEFAULT_BLOCKS.map((block) => ({ ...block })),
  }
}

export function parseServiceDisplayConfig(
  raw: string | ServiceDisplayConfig | undefined,
  kind: ServiceKind
): ServiceDisplayConfig {
  const fallback = defaultServiceDisplayConfig(kind)
  let parsed: unknown = raw
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw) as unknown
    } catch {
      return fallback
    }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return fallback
  }
  const config = parsed as Partial<ServiceDisplayConfig>
  const modes = ['preset', 'preset_custom', 'custom_template']
  const styles = ['standard', 'compact', 'recommended']
  const themes = ['default', 'green', 'coral']
  if (
    !modes.includes(config.mode || '') ||
    !styles.includes(config.style || '') ||
    !themes.includes(config.theme || '') ||
    !Array.isArray(config.fields) ||
    !Array.isArray(config.highlights) ||
    !Array.isArray(config.blocks)
  ) {
    return fallback
  }
  return {
    ...fallback,
    ...config,
    popular: config.popular === true,
    usage_reference_price:
      typeof config.usage_reference_price === 'number' &&
      Number.isFinite(config.usage_reference_price) &&
      config.usage_reference_price > 0
        ? config.usage_reference_price
        : 0,
    description:
      typeof config.description === 'string' ? config.description : '',
    badge: typeof config.badge === 'string' ? config.badge : '',
    fields: config.fields.filter(
      (field): field is string => typeof field === 'string'
    ),
    highlights: config.highlights.filter(
      (highlight): highlight is string => typeof highlight === 'string'
    ),
    blocks: config.blocks.filter(
      (block): block is ServiceDisplayBlock =>
        !!block && typeof block === 'object' && typeof block.type === 'string'
    ),
  }
}

export function serializeServiceDisplayConfig(
  config: ServiceDisplayConfig
): string {
  return JSON.stringify(config)
}

export function getServiceDisplayFieldKeys(kind: ServiceKind): string[] {
  return DEFAULT_FIELDS[kind]
}
