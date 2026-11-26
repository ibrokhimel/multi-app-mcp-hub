export interface ModelOption {
  /** undefined = whatever the Claude Code login uses */
  id: string | undefined;
  name: string;
  description: string;
  cost: string;
}

export const MODELS: ModelOption[] = [
  { id: 'claude-opus-5-5', name: 'Opus 5.5', description: 'Most capable, best for long multi-app tasks', cost: '$$$' },
  { id: 'claude-sonnet-5-5', name: 'Sonnet 5.5', description: 'Fast and capable', cost: '$$' },
  { id: 'claude-haiku-5-5', name: 'Haiku 5.5', description: 'Fastest and cheapest, for simple lookups', cost: '$' },
  { id: undefined, name: 'Claude Code default', description: 'Whatever your Claude Code login uses', cost: '' },
];

export function modelName(id: string | undefined): string {
  return MODELS.find((m) => m.id === id)?.name ?? id ?? 'Claude Code default';
}

export interface EffortOption {
  /** undefined = the model's own default */
  id: string | undefined;
  name: string;
  description: string;
}

/** Reasoning effort levels of the Agent SDK. Higher thinks longer: better on hard multi-step work, slower and dearer. */
export const EFFORTS: EffortOption[] = [
  { id: 'low', name: 'Low', description: 'Quickest. Simple lookups and single steps' },
  { id: 'medium', name: 'Medium', description: 'Balanced for everyday requests' },
  { id: 'high', name: 'High', description: 'Careful. Good for multi-step work across apps' },
  { id: 'xhigh', name: 'Extra high', description: 'Slower, for hard problems' },
  { id: 'max', name: 'Max', description: 'Deepest thinking. Slowest and most expensive' },
  { id: undefined, name: 'Model default', description: 'Let the model decide how hard to think' },
];

export function effortName(id: string | undefined): string {
  return EFFORTS.find((e) => e.id === id)?.name ?? id ?? 'Model default';
}
