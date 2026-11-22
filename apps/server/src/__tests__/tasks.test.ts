import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { createApp } from '../app.js';
import { Database } from 'bun:sqlite';
import { initDb, TaskRepository } from '@omni/db';
import { computeDurationMs, formatTask } from '../routes/tasks.js';
import type { Task } from '@omni/core';
import { unlinkSync } from 'fs';

const TEST_DB_PATH = './data/test_tasks.db';

function setupTestDatabase(withSchema = true): InstanceType<typeof Database> {
  try {
    unlinkSync(TEST_DB_PATH);
  } catch {}

  const sqlite = new Database(TEST_DB_PATH, { create: true });
  if (withSchema) {
    sqlite.exec(`
      CREATE TABLE IF NOT EXISTS tasks (
        id TEXT PRIMARY KEY,
        status TEXT NOT NULL DEFAULT 'pending',
        priority TEXT NOT NULL DEFAULT 'normal',
        execution_mode TEXT NOT NULL,
        model_id TEXT NOT NULL,
        input_prompt TEXT NOT NULL,
        input_messages_json TEXT NOT NULL,
        input_system_context TEXT,
        has_images INTEGER NOT NULL DEFAULT 0,
        plan_json TEXT,
        final_output TEXT,
        evaluation_json TEXT,
        streaming_chunks_json TEXT,
        error TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        completed_at INTEGER
      );

      CREATE TABLE IF NOT EXISTS subtasks (
        id TEXT PRIMARY KEY,
        parent_task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        role TEXT NOT NULL,
        assigned_provider TEXT NOT NULL,
        prompt TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        result_content TEXT,
        result_meta_json TEXT,
        duration_ms INTEGER,
        tokens_estimate INTEGER,
        retries INTEGER NOT NULL DEFAULT 0,
        max_retries INTEGER NOT NULL DEFAULT 3,
        error TEXT,
        created_at INTEGER NOT NULL,
        started_at INTEGER,
        completed_at INTEGER
      );
    `);
  }
  initDb(TEST_DB_PATH);
  return sqlite;
}

describe('Server task routes', () => {
  const originalApiKey = process.env['OMNI_API_KEY'];

  beforeEach(() => {
    process.env['OMNI_API_KEY'] = 'omni-local-dev-key';
  });

  afterEach(() => {
    if (originalApiKey === undefined) {
      delete process.env['OMNI_API_KEY'];
    } else {
      process.env['OMNI_API_KEY'] = originalApiKey;
    }
    try {
      unlinkSync(TEST_DB_PATH);
    } catch {}
  });

  it('GET /v1/tasks returns 200 with empty array on fresh database', async () => {
    setupTestDatabase(true);
    const app = createApp();

    const response = await app.request('/v1/tasks', {
      headers: { Authorization: 'Bearer omni-local-dev-key' },
    });

    expect(response.status).toBe(200);
    const body = (await response.json()) as unknown[];
    expect(Array.isArray(body)).toBe(true);
    expect(body.length).toBe(0);
  });

  it('GET /v1/tasks handles unmigrated SQLite database gracefully without 500 crash', async () => {
    // DB without tasks table created
    setupTestDatabase(false);
    const app = createApp();

    const response = await app.request('/v1/tasks', {
      headers: { Authorization: 'Bearer omni-local-dev-key' },
    });

    expect(response.status).toBe(200);
    const body = (await response.json()) as unknown[];
    expect(Array.isArray(body)).toBe(true);
    expect(body.length).toBe(0);
  });

  it('POST /v1/tasks and GET /v1/tasks return populated task objects', async () => {
    setupTestDatabase(true);
    const app = createApp();

    // Create a task via POST
    const createRes = await app.request('/v1/tasks', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer omni-local-dev-key',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        prompt: 'Build async queue worker',
        modelId: 'gpt-4o',
        executionMode: 'passthrough',
      }),
    });

    expect(createRes.status).toBe(201);
    const createdItem = (await createRes.json()) as any;
    expect(createdItem.id).toBeDefined();
    expect(createdItem.model).toBe('gpt-4o');
    expect(createdItem.prompt).toBe('Build async queue worker');
    expect(createdItem.status).toBe('pending');
    expect(createdItem.subtasks).toBe(0);

    // List tasks via GET
    const listRes = await app.request('/v1/tasks', {
      headers: { Authorization: 'Bearer omni-local-dev-key' },
    });

    expect(listRes.status).toBe(200);
    const list = (await listRes.json()) as any[];
    expect(list.length).toBe(1);
    expect(list[0].id).toBe(createdItem.id);
    expect(list[0].model).toBe('gpt-4o');
    expect(list[0].prompt).toBe('Build async queue worker');
  });

  it('GET /v1/tasks respects limit parameter', async () => {
    setupTestDatabase(true);
    const repo = new TaskRepository();

    await repo.create({
      prompt: 'Task 1',
      modelId: 'gpt-4o',
      executionMode: 'passthrough',
      messages: [{ role: 'user', content: 'Task 1' }],
    });
    await repo.create({
      prompt: 'Task 2',
      modelId: 'claude-3-5-sonnet',
      executionMode: 'passthrough',
      messages: [{ role: 'user', content: 'Task 2' }],
    });
    await repo.create({
      prompt: 'Task 3',
      modelId: 'gemini-1.5-pro',
      executionMode: 'passthrough',
      messages: [{ role: 'user', content: 'Task 3' }],
    });

    const app = createApp();
    const res = await app.request('/v1/tasks?limit=2', {
      headers: { Authorization: 'Bearer omni-local-dev-key' },
    });

    expect(res.status).toBe(200);
    const tasks = (await res.json()) as any[];
    expect(tasks.length).toBe(2);
  });

  it('GET /tasks and GET /api/v1/tasks route aliases work identically', async () => {
    setupTestDatabase(true);
    const app = createApp();

    const res1 = await app.request('/tasks', {
      headers: { Authorization: 'Bearer omni-local-dev-key' },
    });
    expect(res1.status).toBe(200);

    const res2 = await app.request('/api/v1/tasks', {
      headers: { Authorization: 'Bearer omni-local-dev-key' },
    });
    expect(res2.status).toBe(200);
  });

  it('enforces authentication on /v1/tasks when OMNI_API_KEY is configured', async () => {
    setupTestDatabase(true);
    process.env['OMNI_API_KEY'] = 'secret-test-key-123';
    const app = createApp();

    // No auth header -> 401
    const unauthRes = await app.request('/v1/tasks');
    expect(unauthRes.status).toBe(401);

    // Wrong key -> 401
    const wrongKeyRes = await app.request('/v1/tasks', {
      headers: { Authorization: 'Bearer wrong-key' },
    });
    expect(wrongKeyRes.status).toBe(401);

    // Correct key -> 200
    const authRes = await app.request('/v1/tasks', {
      headers: { Authorization: 'Bearer secret-test-key-123' },
    });
    expect(authRes.status).toBe(200);
  });

  it('GET /v1/tasks/feed returns SSE text/event-stream with initial snapshot', async () => {
    setupTestDatabase(true);
    const repo = new TaskRepository();
    await repo.create({
      prompt: 'Feed test prompt',
      modelId: 'gpt-4o',
      executionMode: 'passthrough',
      messages: [{ role: 'user', content: 'Feed test' }],
    });

    const app = createApp();
    const controller = new AbortController();

    const response = await app.request('/v1/tasks/feed', {
      headers: { Authorization: 'Bearer omni-local-dev-key' },
      signal: controller.signal,
    });

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/event-stream');

    const reader = response.body?.getReader();
    expect(reader).toBeDefined();

    if (reader) {
      const { value } = await reader.read();
      const text = new TextDecoder().decode(value);
      expect(text).toContain('event: tasks');
      expect(text).toContain('Feed test prompt');
      controller.abort();
    }
  });

  it('computeDurationMs and formatTask compute duration and format correctly', () => {
    const now = new Date();
    const later = new Date(now.getTime() + 1500);

    const task: Task = {
      id: 'task-123',
      status: 'completed',
      priority: 'normal',
      input: {
        prompt: 'Test prompt for duration',
        messages: [{ role: 'user', content: 'hi' }],
        executionMode: 'passthrough',
        modelId: 'test-model',
      },
      subtasks: [],
      streamingChunks: [],
      createdAt: now,
      updatedAt: later,
      completedAt: later,
    };

    const duration = computeDurationMs(task);
    expect(duration).toBe(1500);

    const formatted = formatTask(task);
    expect(formatted.id).toBe('task-123');
    expect(formatted.model).toBe('test-model');
    expect(formatted.status).toBe('completed');
    expect(formatted.durationMs).toBe(1500);
    expect(formatted.subtaskCount).toBe(0);
    expect(formatted.error).toBeNull();
  });
});
