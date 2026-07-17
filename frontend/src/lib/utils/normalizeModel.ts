const MODEL_DISPLAY_NAMES: Readonly<Record<string, string>> = {
  'claude-sonnet-4-6':          'Sonnet 4.6',
  'claude-opus-4-8':            'Opus 4',
  'claude-haiku-4-5':           'Haiku 4.5',
  'claude-sonnet-4-5':          'Sonnet 4.5',
  'claude-opus-4-5':            'Opus 4.5',
  'claude-haiku-4-0':           'Haiku 4',
  'claude-3-7-sonnet-20250219': 'Sonnet 3.7',
  'claude-3-5-sonnet-20241022': 'Sonnet 3.5',
  'claude-3-5-haiku-20241022':  'Haiku 3.5',
  'claude-3-opus-20240229':     'Opus 3',
  'claude-3-haiku-20240307':    'Haiku 3',
} as const

export function normalizeModelName(raw: string): string {
  const slug = raw.replace(/^anthropic\//, '').trim()
  return MODEL_DISPLAY_NAMES[slug] ?? slug
}
