import type { ApprovalPolicy } from '../../../shared/api';

export const POLICY_LABEL: Record<ApprovalPolicy, string> = {
  always: 'Always ask',
  writes: 'Ask for changes',
  never: 'Trusted (never ask)',
};
