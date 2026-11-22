import { describe, expect, it } from 'bun:test';
import {
  codePointWidth,
  formatDuration,
  pad,
  renderDashboard,
  renderTasks,
  truncateText,
  visibleWidth,
  type DashboardState,
} from '../ui/render.js';
import type { TaskFeedItem } from '../types.js';

function hasLoneSurrogate(str: string): boolean {
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = str.charCodeAt(i + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) {
        return true;
      }
      i++;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return true;
    }
  }
  return false;
}

function createMockState(overrides: Partial<DashboardState> = {}): DashboardState {
  return {
    serverUrl: 'http://localhost:3000',
    refreshMs: 2000,
    apiKeyConfigured: false,
    activePanel: 'tasks',
    lastUpdated: new Date('2026-11-22T20:00:00Z'),
    health: null,
    healthError: null,
    models: [],
    modelsError: null,
    tasks: [],
    tasksError: null,
    ...overrides,
  };
}

describe('TUI Render helpers and Task Feed', () => {
  it('truncateText replaces newlines, tabs and multiple spaces', () => {
    const raw = 'Write an async queue\n\nworker with\tBullMQ in TypeScript.';
    const result = truncateText(raw, 50);
    expect(result).toBe('Write an async queue worker with BullMQ in TypeSc…');
    expect(result.includes('\n')).toBe(false);
    expect(result.includes('\t')).toBe(false);
  });

  it('truncateText preserves emoji surrogate pairs without corruption', () => {
    const raw = '🚀 Rocket launch feature implementation';
    // Max length 10 -> '🚀 Rocket…'
    const result = truncateText(raw, 10);
    expect(result.startsWith('🚀')).toBe(true);
    expect(result.endsWith('…')).toBe(true);
    // Ensure no broken surrogate characters
    expect(() => encodeURIComponent(result)).not.toThrow();
  });

  it('truncateText returns "-" on empty or whitespace string', () => {
    expect(truncateText('', 20)).toBe('-');
    expect(truncateText('   \n\t  ', 20)).toBe('-');
  });

  it('formatDuration handles null, ms, seconds, minutes, and hours', () => {
    expect(formatDuration(null)).toBe('-');
    expect(formatDuration(undefined as any)).toBe('-');
    expect(formatDuration(-10)).toBe('-');
    expect(formatDuration(45)).toBe('45ms');
    expect(formatDuration(850)).toBe('850ms');
    expect(formatDuration(1400)).toBe('1.4s');
    expect(formatDuration(65000)).toBe('1m 5s');
    expect(formatDuration(3665000)).toBe('1h 1m');
  });

  it('renderTasks displays "No tasks recorded yet." when task list is empty', () => {
    const state = createMockState({ tasks: [] });
    const lines = renderTasks(state, false);
    expect(lines[0]).toContain('Recent task feed');
    expect(lines[1]).toContain('No tasks recorded yet.');
  });

  it('renderTasks displays error message when tasksError is set', () => {
    const state = createMockState({
      tasksError: { kind: 'http', statusCode: 503, message: 'Server unreachable' },
    });
    const lines = renderTasks(state, false);
    expect(lines[1]).toContain('Tasks unavailable — Server unreachable');
  });

  it('renderTasks formats columns within 80-column width limit', () => {
    const mockTasks: TaskFeedItem[] = [
      {
        id: '1',
        model: 'gpt-4o',
        prompt: 'Build real-time async task streaming feed for dashboard',
        status: 'completed',
        durationMs: 1400,
        subtaskCount: 2,
        timestamp: '2026-11-22T20:00:00Z',
      },
      {
        id: '2',
        model: 'claude-3-5-sonnet',
        prompt: 'Refactor database migration script for zero downtime',
        status: 'running',
        durationMs: 830,
        subtaskCount: 1,
        timestamp: '2026-11-22T20:01:00Z',
      },
      {
        id: '3',
        model: 'gemini-1.5-pro',
        prompt: 'Summarize meeting transcript from product review',
        status: 'pending',
        durationMs: 45,
        subtaskCount: 0,
        timestamp: '2026-11-22T20:02:00Z',
      },
      {
        id: '4',
        model: 'perplexity',
        prompt: 'Fetch latest research papers on speculative decoding',
        status: 'failed',
        durationMs: 3100,
        subtaskCount: 0,
        timestamp: '2026-11-22T20:03:00Z',
      },
      {
        id: '5',
        model: 'deepseek-coder',
        prompt: 'Fix memory leak in websocket reconnection loop',
        status: 'cancelled',
        durationMs: null,
        subtaskCount: 0,
        timestamp: '2026-11-22T20:04:00Z',
      },
    ];

    const state = createMockState({ tasks: mockTasks });
    const lines = renderTasks(state, false);

    expect(lines.length).toBe(7); // title + header + 5 rows
    expect(lines[1]).toContain('status');
    expect(lines[1]).toContain('model');
    expect(lines[1]).toContain('prompt');
    expect(lines[1]).toContain('elapsed');
    expect(lines[1]).toContain('subs');

    // Check all lines fit within 80 columns
    for (const line of lines) {
      // Strip ANSI escape codes if any
      const stripped = line.replace(/\u001b\[[0-9;]*m/g, '');
      expect(stripped.length).toBeLessThanOrEqual(80);
    }

    // Verify row contents
    expect(lines[2]).toContain('✓ completed');
    expect(lines[2]).toContain('gpt-4o');
    expect(lines[2]).toContain('1.4s');
    expect(lines[2]).toContain('2 sub');

    expect(lines[3]).toContain('○ running');
    expect(lines[3]).toContain('claude-3-5-sonnet');
    expect(lines[3]).toContain('830ms');
    expect(lines[3]).toContain('1 sub');

    expect(lines[4]).toContain('· pending');
    expect(lines[5]).toContain('✗ failed');
    expect(lines[6]).toContain('⊘ cancelled');
  });

  it('renderDashboard includes task panel in full output', () => {
    const state = createMockState({
      tasks: [
        {
          id: '1',
          model: 'gpt-4o',
          prompt: 'Test task',
          status: 'completed',
          durationMs: 500,
          subtaskCount: 0,
          timestamp: null,
        },
      ],
    });

    const rendered = renderDashboard(state, { color: false, clearScreen: false });
    expect(rendered).toContain('Recent task feed');
    expect(rendered).toContain('✓ completed');
    expect(rendered).toContain('gpt-4o');
  });

  it('renderTasks never corrupts surrogate pairs on 14+ emoji prompts', () => {
    const emojiCounts = [14, 15, 20, 50];

    for (const count of emojiCounts) {
      const prompt = '💡'.repeat(count);
      const state = createMockState({
        tasks: [
          {
            id: '1',
            model: 'model-a',
            prompt,
            status: 'pending',
            durationMs: 0,
            subtaskCount: 0,
            timestamp: null,
          },
        ],
      });

      const lines = renderTasks(state, false);
      const row = lines[2];
      expect(row).toBeDefined();

      const ellipsisIdx = row!.indexOf('…');
      expect(ellipsisIdx).toBeGreaterThan(-1);

      // Verify character right before ellipsis is NOT a lone high surrogate
      const codeBeforeEllipsis = row!.charCodeAt(ellipsisIdx - 1);
      const isHighSurrogate = codeBeforeEllipsis >= 0xd800 && codeBeforeEllipsis <= 0xdbff;
      expect(isHighSurrogate).toBe(false);

      // Verify no lone surrogates exist anywhere in the line
      expect(hasLoneSurrogate(row!)).toBe(false);

      // Ensure valid URI encoding (which throws on lone surrogates)
      expect(() => encodeURIComponent(row!)).not.toThrow();
    }

    // Direct truncateText and pad verification with mixed emojis
    const mixedEmojis = '🚀🎉✨💡'.repeat(8);
    const truncated = truncateText(mixedEmojis, 26);
    expect(hasLoneSurrogate(truncated)).toBe(false);
    expect(() => encodeURIComponent(truncated)).not.toThrow();

    const padded = pad(truncated, 28);
    expect(hasLoneSurrogate(padded)).toBe(false);
    expect(visibleWidth(padded)).toBe(28);
  });

  it('renderTasks strictly keeps table rows <= 78 visual columns on CJK and fullwidth prompts', () => {
    const cjkPrompts = [
      '这是一段测试中文字符串用于测试终端显示列数是否超出限制', // 26 CJK characters
      '这是一段测试中文字符串用于测试终端显示列数是否超出限制'.repeat(3), // 78 CJK characters
      '！ＡＢＣＤＥＦＧＨＩＪＫＬＭＮＯＰＱＲＳＴＵＶＷＸＹＺ１２３４５６', // 32 fullwidth characters
      '✨ 构建实时任务流 (Real-time Task Feed) 测试中文字符串超长行', // mixed CJK + emoji + ASCII
    ];

    for (const prompt of cjkPrompts) {
      const state = createMockState({
        tasks: [
          {
            id: 'cjk-task',
            model: 'qwen-2.5-72b',
            prompt,
            status: 'planning',
            durationMs: 120000,
            subtaskCount: 1,
            timestamp: '2026-11-22T20:00:00Z',
          },
        ],
      });

      // Verify both uncolored and ANSI colored modes
      for (const color of [false, true]) {
        const lines = renderTasks(state, color);

        for (const line of lines) {
          // Terminal visual display width calculation
          const visWidth = visibleWidth(line);
          expect(visWidth).toBeLessThanOrEqual(78);

          // Challenger's exact CJK formula check (stripping ANSI escapes)
          const stripped = line.replace(/\u001b\[[0-9;]*m/g, '');
          let challengerWidth = 0;
          for (const ch of stripped) {
            const c = ch.codePointAt(0)!;
            challengerWidth += (c >= 0x4e00 && c <= 0x9fff) ? 2 : 1;
          }
          expect(challengerWidth).toBeLessThanOrEqual(78);
        }
      }
    }
  });

  it('renderTasks and truncateText sanitize raw ANSI escape codes and control characters', () => {
    const rawAnsiPrompt = '\x1b[38;2;255;100;50mCustomRGBColorLongText\x1b[0m';
    const unclosedAnsiPrompt = '\x1b[1;31mUnclosedBoldRedPromptText';
    const controlCharPrompt = '\x00NullByte\x07Bell\x08Backspace\x7fDeleteText';

    // Verify truncateText directly strips ANSI and control codes
    expect(truncateText(rawAnsiPrompt, 26)).toBe('CustomRGBColorLongText');
    expect(truncateText(unclosedAnsiPrompt, 26)).toBe('UnclosedBoldRedPromptText');
    expect(truncateText(controlCharPrompt, 26)).toBe('NullByteBellBackspaceDele…');

    // Verify in renderTasks
    const state = createMockState({
      tasks: [
        {
          id: 'ansi-1',
          model: 'omni-model',
          prompt: rawAnsiPrompt,
          status: 'running',
          durationMs: 100,
          subtaskCount: 0,
          timestamp: null,
        },
        {
          id: 'ansi-2',
          model: 'omni-model',
          prompt: unclosedAnsiPrompt,
          status: 'pending',
          durationMs: 50,
          subtaskCount: 0,
          timestamp: null,
        },
      ],
    });

    const lines = renderTasks(state, false);
    for (const line of lines) {
      // Row must not contain unescaped raw CSI escapes from the prompt
      expect(line.includes('\x1b[38;2;')).toBe(false);
      expect(line.includes('\x1b[1;31m')).toBe(false);
      expect(visibleWidth(line)).toBeLessThanOrEqual(78);
    }
  });

  it('truncateText and pad handle extreme inputs (50k chars, empty, lone surrogates)', () => {
    // 50,000 characters
    const massive = 'X'.repeat(50000);
    const start = performance.now();
    const truncated = truncateText(massive, 26);
    const elapsed = performance.now() - start;

    expect(elapsed).toBeLessThan(50); // fast execution
    expect(visibleWidth(truncated)).toBe(26);
    expect(truncated.endsWith('…')).toBe(true);

    // Empty or non-printable strings
    expect(truncateText('\x00\x07\x1b', 26)).toBe('-');
    expect(truncateText('', 26)).toBe('-');
    expect(truncateText('     ', 26)).toBe('-');

    // Lone surrogate inputs are sanitized cleanly without throwing
    const loneSurrogatePrompt = '\uD83D\uD83Dhello\uDCA1world\uD83D';
    const sanitized = truncateText(loneSurrogatePrompt, 26);
    expect(hasLoneSurrogate(sanitized)).toBe(false);
    expect(() => encodeURIComponent(sanitized)).not.toThrow();

    // pad helper guarantees exact visual width
    expect(visibleWidth(pad('test', 10))).toBe(10);
    expect(visibleWidth(pad('💡💡', 10))).toBe(10);
    expect(visibleWidth(pad('中文测试', 10))).toBe(10);
    expect(visibleWidth(pad('🚀'.repeat(10), 10))).toBe(10);
  });
});
