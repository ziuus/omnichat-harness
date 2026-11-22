import { describe, expect, it } from 'bun:test';
import {
  normalizeHealth,
  normalizeModels,
  normalizeProviderStatus,
  normalizeTasks,
  normalizeTaskStatus,
} from '../client/api.js';

describe('TUI API normalization', () => {
  it('normalizes health payloads from the server', () => {
    const health = normalizeHealth({
      status: 'ok',
      version: '0.1.0',
      models: 4,
      providers: {
        total: 2,
        healthy: 1,
        statuses: { chatgpt: 'healthy', gemini: 'rate-limited', weird: 'warming' },
      },
      browser: { running: true, contexts: 3 },
      uptime: 65,
      timestamp: '2026-05-27T00:00:00.000Z',
    });

    expect(health.serverStatus).toBe('healthy');
    expect(health.modelCount).toBe(4);
    expect(health.browser?.contexts).toBe(3);
    expect(health.providers.statuses.chatgpt).toBe('healthy');
    expect(health.providers.statuses.weird).toBe('unknown');
  });

  it('handles null browser and empty providers', () => {
    const health = normalizeHealth({ status: 'degraded', providers: { statuses: {} }, browser: null });

    expect(health.serverStatus).toBe('degraded');
    expect(health.browser).toBeNull();
    expect(health.providers.total).toBe(0);
  });

  it('normalizes OpenAI model list extensions', () => {
    const models = normalizeModels({
      object: 'list',
      data: [
        { id: 'chatgpt', owned_by: 'omni', root: 'chatgpt', 'x-omni-status': 'healthy' },
        { id: 'omni-code', owned_by: 'omni', root: 'omni-code', 'x-omni-status': 'missing' },
      ],
    });

    expect(models).toHaveLength(2);
    expect(models[0]?.omniStatus).toBe('healthy');
    expect(models[1]?.omniStatus).toBe('unknown');
  });

  it('keeps status labels in the supported set', () => {
    expect(normalizeProviderStatus('rate-limited')).toBe('rate-limited');
    expect(normalizeProviderStatus('offline')).toBe('unknown');
    expect(normalizeProviderStatus(null)).toBe('unknown');
  });

  it('normalizes task array from server with direct fields', () => {
    const tasks = normalizeTasks([
      {
        id: 't-1',
        model: 'gpt-4o',
        prompt: 'Generate unit tests',
        status: 'completed',
        durationMs: 1250,
        subtasks: 2,
        timestamp: '2026-11-22T20:00:00Z',
      },
    ]);

    expect(tasks).toHaveLength(1);
    expect(tasks[0]).toEqual({
      id: 't-1',
      model: 'gpt-4o',
      prompt: 'Generate unit tests',
      status: 'completed',
      durationMs: 1250,
      subtaskCount: 2,
      timestamp: '2026-11-22T20:00:00Z',
    });
  });

  it('normalizes task items from object with data or tasks array and nested input', () => {
    const tasksFromData = normalizeTasks({
      data: [
        {
          id: 't-2',
          status: 'running',
          input: {
            modelId: 'claude-3-5-sonnet',
            prompt: 'Refactor renderer',
          },
          subtasks: [{ id: 'sub-1' }],
          createdAt: '2026-11-22T20:01:00Z',
        },
      ],
    });

    expect(tasksFromData).toHaveLength(1);
    expect(tasksFromData[0]?.id).toBe('t-2');
    expect(tasksFromData[0]?.model).toBe('claude-3-5-sonnet');
    expect(tasksFromData[0]?.prompt).toBe('Refactor renderer');
    expect(tasksFromData[0]?.status).toBe('running');
    expect(tasksFromData[0]?.subtaskCount).toBe(1);
    expect(tasksFromData[0]?.durationMs).toBeNull();
    expect(tasksFromData[0]?.timestamp).toBe('2026-11-22T20:01:00Z');

    const tasksFromTasks = normalizeTasks({
      tasks: [
        {
          id: 't-3',
          modelId: 'gemini-1.5-pro',
          inputPrompt: 'Summarize transcript',
          status: 'pending',
          elapsedMs: 80,
          subtaskCount: 0,
        },
      ],
    });

    expect(tasksFromTasks).toHaveLength(1);
    expect(tasksFromTasks[0]?.id).toBe('t-3');
    expect(tasksFromTasks[0]?.model).toBe('gemini-1.5-pro');
    expect(tasksFromTasks[0]?.prompt).toBe('Summarize transcript');
    expect(tasksFromTasks[0]?.status).toBe('pending');
    expect(tasksFromTasks[0]?.durationMs).toBe(80);
    expect(tasksFromTasks[0]?.subtaskCount).toBe(0);
  });

  it('normalizeTaskStatus maps valid statuses and falls back safely', () => {
    expect(normalizeTaskStatus('pending')).toBe('pending');
    expect(normalizeTaskStatus('planning')).toBe('planning');
    expect(normalizeTaskStatus('routing')).toBe('routing');
    expect(normalizeTaskStatus('running')).toBe('running');
    expect(normalizeTaskStatus('awaiting-subtasks')).toBe('awaiting-subtasks');
    expect(normalizeTaskStatus('evaluating')).toBe('evaluating');
    expect(normalizeTaskStatus('synthesizing')).toBe('synthesizing');
    expect(normalizeTaskStatus('completed')).toBe('completed');
    expect(normalizeTaskStatus('failed')).toBe('failed');
    expect(normalizeTaskStatus('cancelled')).toBe('cancelled');
    expect(normalizeTaskStatus('unknown-status')).toBe('pending');
    expect(normalizeTaskStatus(null)).toBe('pending');
  });

  it('normalizeTasks throws on invalid non-array non-object payload', () => {
    expect(() => normalizeTasks('not an array')).toThrow();
    expect(() => normalizeTasks(null)).toThrow();
    expect(() => normalizeTasks({ invalid: 123 })).toThrow();
  });
});
