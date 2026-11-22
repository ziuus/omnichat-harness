import { describe, expect, it } from 'bun:test';
import {
  ANSI,
  providerStatusPresentation,
  serverStatusPresentation,
  taskStatusPresentation,
} from '../ui/status.js';

describe('status presentation', () => {
  it('maps provider states to readable labels and icons', () => {
    expect(providerStatusPresentation('healthy')).toMatchObject({ label: 'healthy', icon: '●' });
    expect(providerStatusPresentation('degraded')).toMatchObject({ label: 'degraded', icon: '▲' });
    expect(providerStatusPresentation('rate-limited')).toMatchObject({ label: 'rate-limited', icon: '◷' });
    expect(providerStatusPresentation('unavailable')).toMatchObject({ label: 'unavailable', icon: '×' });
    expect(providerStatusPresentation('unknown')).toMatchObject({ label: 'unknown', icon: '?' });
  });

  it('maps server states to readable labels', () => {
    expect(serverStatusPresentation('healthy').label).toBe('healthy');
    expect(serverStatusPresentation('degraded').label).toBe('degraded');
    expect(serverStatusPresentation('unavailable').label).toBe('unavailable');
  });

  it('maps task states to readable labels, icons (✓, ○, ✗, ·, ⊘), and ANSI colors', () => {
    const completed = taskStatusPresentation('completed');
    expect(completed.label).toBe('completed');
    expect(completed.icon).toBe('✓');
    expect(completed.color).toBe(ANSI.green);

    const running = taskStatusPresentation('running');
    expect(running.label).toBe('running');
    expect(running.icon).toBe('○');
    expect(running.color).toBe(ANSI.cyan);

    const failed = taskStatusPresentation('failed');
    expect(failed.label).toBe('failed');
    expect(failed.icon).toBe('✗');
    expect(failed.color).toBe(ANSI.red);

    const pending = taskStatusPresentation('pending');
    expect(pending.label).toBe('pending');
    expect(pending.icon).toBe('·');
    expect(pending.color).toBe(ANSI.yellow);

    const cancelled = taskStatusPresentation('cancelled');
    expect(cancelled.label).toBe('cancelled');
    expect(cancelled.icon).toBe('⊘');
    expect(cancelled.color).toBe(ANSI.gray);

    expect(taskStatusPresentation('planning').icon).toBe('◇');
    expect(taskStatusPresentation('routing').icon).toBe('⇄');
    expect(taskStatusPresentation('awaiting-subtasks').icon).toBe('…');
    expect(taskStatusPresentation('evaluating').icon).toBe('⚖');
    expect(taskStatusPresentation('synthesizing').icon).toBe('✦');

    const unknown = taskStatusPresentation('something-else');
    expect(unknown.label).toBe('something-else');
    expect(unknown.icon).toBe('?');
  });
});
