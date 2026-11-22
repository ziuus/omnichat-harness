// apps/server/src/routes/tasks.ts
// GET /v1/tasks, GET /v1/tasks/feed, POST /v1/tasks, GET /v1/tasks/:id

import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import { TaskRepository } from '@omni/db';
import type { Task } from '@omni/core';

export interface TaskFeedResponseItem {
  readonly id: string;
  readonly model: string;
  readonly modelId: string;
  readonly prompt: string;
  readonly status: string;
  readonly durationMs: number | null;
  readonly subtasks: number;
  readonly subtaskCount: number;
  readonly timestamp: string | null;
  readonly createdAt: string | null;
  readonly completedAt: string | null;
  readonly error: string | null;
}

export function computeDurationMs(task: Task): number | null {
  if (task.completedAt && task.createdAt) {
    const start = new Date(task.createdAt).getTime();
    const end = new Date(task.completedAt).getTime();
    if (!Number.isNaN(start) && !Number.isNaN(end) && end >= start) {
      return end - start;
    }
  }

  if (task.subtasks && task.subtasks.length > 0) {
    let subtaskDurationSum = 0;
    let found = false;
    for (const sub of task.subtasks) {
      const ms = (sub as { durationMs?: unknown }).durationMs;
      if (typeof ms === 'number' && ms > 0) {
        subtaskDurationSum += ms;
        found = true;
      }
    }
    if (found) {
      return subtaskDurationSum;
    }
  }

  if (task.status === 'running' && task.createdAt) {
    const start = new Date(task.createdAt).getTime();
    if (!Number.isNaN(start)) {
      return Math.max(0, Date.now() - start);
    }
  }

  return null;
}

export function formatTask(task: Task): TaskFeedResponseItem {
  const modelId = task.input?.modelId || 'omni-default';
  const prompt = task.input?.prompt || '';
  const createdAtIso =
    task.createdAt instanceof Date
      ? task.createdAt.toISOString()
      : task.createdAt
        ? String(task.createdAt)
        : null;
  const completedAtIso =
    task.completedAt instanceof Date
      ? task.completedAt.toISOString()
      : task.completedAt
        ? String(task.completedAt)
        : null;
  const subCount = task.subtasks?.length ?? 0;

  return {
    id: task.id,
    model: modelId,
    modelId,
    prompt,
    status: task.status,
    durationMs: computeDurationMs(task),
    subtasks: subCount,
    subtaskCount: subCount,
    timestamp: createdAtIso,
    createdAt: createdAtIso,
    completedAt: completedAtIso,
    error: task.error ?? null,
  };
}

const app = new Hono();

// GET /v1/tasks/feed (SSE streaming)
app.get('/feed', (c) => {
  return streamSSE(c, async (stream) => {
    let active = true;

    const fetchTasks = async (): Promise<TaskFeedResponseItem[]> => {
      try {
        const repo = new TaskRepository();
        const tasks = await repo.listRecent(20);
        return tasks.map(formatTask);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        if (message.includes('no such table')) {
          return [];
        }
        return [];
      }
    };

    let interval: Timer | null = null;

    const cleanup = () => {
      active = false;
      if (interval) {
        clearInterval(interval);
        interval = null;
      }
    };

    stream.onAbort(cleanup);
    c.req.raw?.signal?.addEventListener('abort', cleanup);

    // Send initial snapshot immediately
    const initialTasks = await fetchTasks();
    await stream.writeSSE({
      event: 'tasks',
      data: JSON.stringify(initialTasks),
    });

    // Periodic updates every 2,000ms
    interval = setInterval(async () => {
      if (!active) {
        if (interval) {
          clearInterval(interval);
          interval = null;
        }
        return;
      }
      try {
        const updatedTasks = await fetchTasks();
        await stream.writeSSE({
          event: 'tasks',
          data: JSON.stringify(updatedTasks),
        });
      } catch {
        cleanup();
      }
    }, 2000);

    // Keep stream open while active
    while (active) {
      try {
        await stream.sleep(1000);
      } catch {
        break;
      }
    }

    cleanup();
  });
});

// GET /v1/tasks (JSON list)
app.get('/', async (c) => {
  const limitParam = c.req.query('limit');
  const parsedLimit = limitParam ? Number.parseInt(limitParam, 10) : 20;
  const limit = Number.isFinite(parsedLimit) ? Math.min(Math.max(1, parsedLimit), 100) : 20;

  try {
    const repo = new TaskRepository();
    const tasks = await repo.listRecent(limit);
    return c.json(tasks.map(formatTask));
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    if (message.includes('no such table')) {
      // Unmigrated SQLite database: return empty list safely without crashing
      return c.json([]);
    }
    console.error('[tasks] Error listing tasks:', err);
    return c.json([]);
  }
});

// POST /v1/tasks (Create task)
app.post('/', async (c) => {
  try {
    const body = await c.req.json().catch(() => ({}));
    const prompt = typeof body.prompt === 'string' ? body.prompt : 'Default task prompt';
    const modelId =
      typeof body.modelId === 'string'
        ? body.modelId
        : typeof body.model === 'string'
          ? body.model
          : 'omni-default';

    const executionMode =
      body.executionMode === 'self-orchestrated' ||
      body.executionMode === 'middleman'
        ? body.executionMode
        : 'passthrough';

    const repo = new TaskRepository();
    const created = await repo.create({
      prompt,
      modelId,
      executionMode,
      messages: Array.isArray(body.messages) ? body.messages : [{ role: 'user', content: prompt }],
    });

    return c.json(formatTask(created), 201);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    if (message.includes('no such table')) {
      return c.json(
        {
          error: {
            message: 'Database not migrated: table tasks does not exist',
            type: 'database_unmigrated',
          },
        },
        503,
      );
    }
    return c.json({ error: { message, type: 'task_creation_error' } }, 500);
  }
});

// GET /v1/tasks/:id
app.get('/:id', async (c) => {
  const id = c.req.param('id');
  try {
    const repo = new TaskRepository();
    const task = await repo.findById(id);
    if (!task) {
      return c.json({ error: { message: `Task not found: ${id}`, type: 'not_found' } }, 404);
    }
    return c.json(formatTask(task));
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    if (message.includes('no such table')) {
      return c.json({ error: { message: `Task not found: ${id}`, type: 'not_found' } }, 404);
    }
    return c.json({ error: { message, type: 'database_error' } }, 500);
  }
});

export default app;
