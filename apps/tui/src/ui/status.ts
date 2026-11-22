import type { HealthOverview, ProviderStatus, TaskStatus } from '../types.js';

export interface StatusPresentation {
  readonly label: string;
  readonly icon: string;
  readonly color: string;
}

export const ANSI = {
  reset: '\u001b[0m',
  bold: '\u001b[1m',
  dim: '\u001b[2m',
  red: '\u001b[31m',
  green: '\u001b[32m',
  yellow: '\u001b[33m',
  blue: '\u001b[34m',
  magenta: '\u001b[35m',
  cyan: '\u001b[36m',
  gray: '\u001b[90m',
  clear: '\u001b[2J\u001b[H',
} as const;

export function providerStatusPresentation(status: ProviderStatus): StatusPresentation {
  switch (status) {
    case 'healthy':
      return { label: 'healthy', icon: '●', color: ANSI.green };
    case 'degraded':
      return { label: 'degraded', icon: '▲', color: ANSI.yellow };
    case 'rate-limited':
      return { label: 'rate-limited', icon: '◷', color: ANSI.magenta };
    case 'unavailable':
      return { label: 'unavailable', icon: '×', color: ANSI.red };
    case 'unknown':
      return { label: 'unknown', icon: '?', color: ANSI.gray };
  }
}

export function serverStatusPresentation(status: HealthOverview['serverStatus']): StatusPresentation {
  switch (status) {
    case 'healthy':
      return { label: 'healthy', icon: '●', color: ANSI.green };
    case 'degraded':
      return { label: 'degraded', icon: '▲', color: ANSI.yellow };
    case 'unavailable':
      return { label: 'unavailable', icon: '×', color: ANSI.red };
  }
}

export function taskStatusPresentation(status: TaskStatus | string): StatusPresentation {
  switch (status) {
    case 'completed':
      return { label: 'completed', icon: '✓', color: ANSI.green };
    case 'running':
      return { label: 'running', icon: '○', color: ANSI.cyan };
    case 'planning':
      return { label: 'planning', icon: '◇', color: ANSI.cyan };
    case 'routing':
      return { label: 'routing', icon: '⇄', color: ANSI.blue };
    case 'awaiting-subtasks':
      return { label: 'awaiting-subtasks', icon: '…', color: ANSI.yellow };
    case 'evaluating':
      return { label: 'evaluating', icon: '⚖', color: ANSI.magenta };
    case 'synthesizing':
      return { label: 'synthesizing', icon: '✦', color: ANSI.magenta };
    case 'pending':
      return { label: 'pending', icon: '·', color: ANSI.yellow };
    case 'failed':
      return { label: 'failed', icon: '✗', color: ANSI.red };
    case 'cancelled':
      return { label: 'cancelled', icon: '⊘', color: ANSI.gray };
    default:
      return { label: status || 'unknown', icon: '?', color: ANSI.gray };
  }
}

export function paint(value: string, color: string, enabled: boolean): string {
  return enabled ? `${color}${value}${ANSI.reset}` : value;
}
