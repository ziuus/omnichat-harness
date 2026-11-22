import type { FetchErrorInfo, HealthOverview, ModelInfo, TaskFeedItem } from '../types.js';
import { ANSI, paint, providerStatusPresentation, serverStatusPresentation, taskStatusPresentation } from './status.js';

export type ActivePanel = 'overview' | 'providers' | 'models' | 'tasks';

export interface DashboardState {
  readonly serverUrl: string;
  readonly refreshMs: number;
  readonly apiKeyConfigured: boolean;
  readonly activePanel: ActivePanel;
  readonly lastUpdated: Date | null;
  readonly health: HealthOverview | null;
  readonly healthError: FetchErrorInfo | null;
  readonly models: readonly ModelInfo[];
  readonly modelsError: FetchErrorInfo | null;
  readonly tasks: readonly TaskFeedItem[];
  readonly tasksError: FetchErrorInfo | null;
}

interface RenderOptions {
  readonly color: boolean;
  readonly clearScreen: boolean;
}

const PANEL_ORDER: readonly ActivePanel[] = ['overview', 'providers', 'models', 'tasks'];

const ANSI_REGEX = /\x1B(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)|[@-Z\\-_])/g;
const CONTROL_REGEX = /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F-\x9F]/g;
const LONE_SURROGATE_REGEX = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

export function codePointWidth(code: number): number {
  if (code < 32 || (code >= 0x7f && code < 0xa0) || (code >= 0xd800 && code <= 0xdfff)) {
    return 0;
  }
  if (
    code === 0xad ||
    (code >= 0x0300 && code <= 0x036f) ||
    (code >= 0x1ab0 && code <= 0x1aff) ||
    (code >= 0x1dc0 && code <= 0x1dff) ||
    (code >= 0x200b && code <= 0x200f) ||
    (code >= 0x202a && code <= 0x202e) ||
    (code >= 0x2060 && code <= 0x206f) ||
    (code >= 0xfe00 && code <= 0xfe0f) ||
    (code >= 0xe0100 && code <= 0xe01ef)
  ) {
    return 0;
  }
  if (
    (code >= 0x1100 && code <= 0x115f) ||
    (code >= 0x2e80 && code <= 0x303e) ||
    (code >= 0x3040 && code <= 0x33ff) ||
    (code >= 0x3400 && code <= 0x4dbf) ||
    (code >= 0x4e00 && code <= 0x9fff) ||
    (code >= 0xa960 && code <= 0xa97f) ||
    (code >= 0xac00 && code <= 0xd7a3) ||
    (code >= 0xd7b0 && code <= 0xd7ff) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    (code >= 0xfe10 && code <= 0xfe19) ||
    (code >= 0xfe30 && code <= 0xfe6f) ||
    (code >= 0xff01 && code <= 0xff60) ||
    (code >= 0xffe0 && code <= 0xffe6) ||
    (code >= 0x1f300 && code <= 0x1faff) ||
    (code >= 0x20000 && code <= 0x2fffd) ||
    (code >= 0x30000 && code <= 0x3fffd)
  ) {
    return 2;
  }
  return 1;
}

export function visibleWidth(str: string): number {
  const stripped = str.replace(ANSI_REGEX, '');
  let width = 0;
  for (const char of stripped) {
    const code = char.codePointAt(0);
    if (code !== undefined) {
      width += codePointWidth(code);
    }
  }
  return width;
}

export function pad(value: string, width: number): string {
  if (width <= 0) return '';
  const currentWidth = visibleWidth(value);
  if (currentWidth === width) {
    return value;
  }
  if (currentWidth < width) {
    return value + ' '.repeat(width - currentWidth);
  }

  const targetWidth = Math.max(0, width - 1);
  let truncated = '';
  let cur = 0;
  for (const char of value) {
    const code = char.codePointAt(0);
    const w = code !== undefined ? codePointWidth(code) : 1;
    if (cur + w > targetWidth) {
      break;
    }
    truncated += char;
    cur += w;
  }
  const result = truncated + '…';
  const resWidth = cur + 1;
  if (resWidth < width) {
    return result + ' '.repeat(width - resWidth);
  }
  return result;
}

export function nextPanel(panel: ActivePanel): ActivePanel {
  const index = PANEL_ORDER.indexOf(panel);
  return PANEL_ORDER[(index + 1) % PANEL_ORDER.length] ?? 'overview';
}

export function renderDashboard(state: DashboardState, options: RenderOptions): string {
  const lines: string[] = [];
  if (options.clearScreen) {
    lines.push(ANSI.clear);
  }

  lines.push(paint('OmniChat Harness TUI', ANSI.bold + ANSI.cyan, options.color));
  lines.push(`${paint('Server', ANSI.dim, options.color)} ${state.serverUrl}  ${paint('Refresh', ANSI.dim, options.color)} ${state.refreshMs}ms  ${paint('Keys', ANSI.dim, options.color)} ${state.apiKeyConfigured ? 'configured' : 'not configured'}`);
  lines.push(`${paint('Updated', ANSI.dim, options.color)} ${state.lastUpdated ? state.lastUpdated.toLocaleTimeString() : 'waiting'}  ${paint('Controls', ANSI.dim, options.color)} q/Ctrl+C quit · r refresh · Tab panel`);
  lines.push('');
  lines.push(...renderOverview(state, options.color));
  lines.push('');
  lines.push(...renderProviders(state, options.color));
  lines.push('');
  lines.push(...renderModels(state, options.color));
  lines.push('');
  lines.push(...renderTasks(state, options.color));
  lines.push('');
  lines.push(paint('Session hint: if browser sessions are missing or unavailable, run `bun run session:init`.', ANSI.dim, options.color));

  return lines.join('\n');
}

function renderOverview(state: DashboardState, color: boolean): readonly string[] {
  const title = panelTitle('overview', 'Health overview', state.activePanel, color);
  if (state.healthError) {
    return [title, `  ${paint('Unavailable', ANSI.red, color)} — ${state.healthError.message}`];
  }
  if (!state.health) {
    return [title, '  Loading health...'];
  }

  const health = state.health;
  const status = serverStatusPresentation(health.serverStatus);
  const browser = health.browser;
  const browserText = browser
    ? `${browser.running ? 'running' : 'not running'} (${browser.contexts} contexts)`
    : 'not running (0 contexts)';

  return [
    title,
    `  Status      ${paint(`${status.icon} ${status.label}`, status.color, color)} (${health.rawStatus})`,
    `  Uptime      ${formatUptime(health.uptimeSeconds)}`,
    `  Models      ${health.modelCount ?? 'unknown'}`,
    `  Browser     ${browserText}`,
    `  Providers   ${health.providers.healthy}/${health.providers.total} healthy`,
  ];
}

function renderProviders(state: DashboardState, color: boolean): readonly string[] {
  const title = panelTitle('providers', 'Provider status', state.activePanel, color);
  if (!state.health || Object.keys(state.health.providers.statuses).length === 0) {
    return [title, '  No provider snapshot yet.'];
  }

  const rows = Object.entries(state.health.providers.statuses)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, status]) => {
      const presentation = providerStatusPresentation(status);
      return `  ${pad(name, 18)} ${paint(`${presentation.icon} ${presentation.label}`, presentation.color, color)}`;
    });

  return [title, ...rows];
}

function renderModels(state: DashboardState, color: boolean): readonly string[] {
  const title = panelTitle('models', 'Models', state.activePanel, color);
  if (state.modelsError) {
    return [title, `  ${paint('Models unavailable', ANSI.yellow, color)} — ${state.modelsError.message}`];
  }
  if (state.models.length === 0) {
    return [title, '  No models returned yet.'];
  }

  const header = `  ${pad('id', 20)} ${pad('owner', 14)} ${pad('root', 20)} status`;
  const rows = state.models.map((model) => {
    const presentation = providerStatusPresentation(model.omniStatus);
    return `  ${pad(model.id, 20)} ${pad(model.owner ?? '-', 14)} ${pad(model.root ?? '-', 20)} ${paint(`${presentation.icon} ${presentation.label}`, presentation.color, color)}`;
  });

  return [title, paint(header, ANSI.dim, color), ...rows];
}

export function renderTasks(state: DashboardState, color: boolean): readonly string[] {
  const title = panelTitle('tasks', 'Recent task feed', state.activePanel, color);
  if (state.tasksError) {
    return [title, `  ${paint('Tasks unavailable', ANSI.yellow, color)} — ${state.tasksError.message}`];
  }
  if (!state.tasks || state.tasks.length === 0) {
    return [title, '  No tasks recorded yet.'];
  }

  const header = `  ${pad('status', 12)} ${pad('model', 18)} ${pad('prompt', 28)} ${pad('elapsed', 8)} subs`;
  const rows = state.tasks.slice(0, 10).map((task) => {
    const presentation = taskStatusPresentation(task.status);
    const rawStatus = `${presentation.icon} ${presentation.label}`;
    const statusCol = paint(pad(rawStatus, 12), presentation.color, color);
    const modelCol = pad(task.model || '-', 18);
    const promptCol = pad(truncateText(task.prompt, 26), 28);
    const elapsedCol = pad(formatDuration(task.durationMs), 8);
    const subsCol = task.subtaskCount > 0 ? `${task.subtaskCount} sub` : '-';

    return `  ${statusCol} ${modelCol} ${promptCol} ${elapsedCol} ${subsCol}`;
  });

  return [title, paint(header, ANSI.dim, color), ...rows];
}

export function truncateText(text: string, maxLength: number): string {
  const sanitized = text
    .replace(ANSI_REGEX, '')
    .replace(CONTROL_REGEX, '')
    .replace(LONE_SURROGATE_REGEX, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!sanitized) return '-';
  if (maxLength <= 0) return '';

  const totalWidth = visibleWidth(sanitized);
  if (totalWidth <= maxLength) {
    return sanitized;
  }

  const targetWidth = Math.max(0, maxLength - 1);
  let truncated = '';
  let curWidth = 0;

  for (const char of sanitized) {
    const code = char.codePointAt(0);
    const w = code !== undefined ? codePointWidth(code) : 1;
    if (curWidth + w > targetWidth) {
      break;
    }
    truncated += char;
    curWidth += w;
  }

  return truncated + '…';
}

export function formatDuration(durationMs: number | null): string {
  if (durationMs === null || durationMs === undefined || durationMs < 0 || !Number.isFinite(durationMs)) {
    return '-';
  }
  if (durationMs < 1000) {
    return `${Math.round(durationMs)}ms`;
  }
  const seconds = durationMs / 1000;
  if (seconds < 60) {
    return `${seconds.toFixed(1)}s`;
  }
  const minutes = Math.floor(seconds / 60);
  const remainingSecs = Math.floor(seconds % 60);
  if (minutes < 60) {
    return `${minutes}m ${remainingSecs}s`;
  }
  const hours = Math.floor(minutes / 60);
  const remainingMins = minutes % 60;
  return `${hours}h ${remainingMins}m`;
}

function panelTitle(panel: ActivePanel, label: string, activePanel: ActivePanel, color: boolean): string {
  const marker = panel === activePanel ? '▶' : ' ';
  return paint(`${marker} ${label}`, panel === activePanel ? ANSI.bold + ANSI.blue : ANSI.bold, color);
}

function formatUptime(seconds: number | null): string {
  if (seconds === null) {
    return 'unknown';
  }

  const total = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(total / 3_600);
  const minutes = Math.floor((total % 3_600) / 60);
  const secs = total % 60;
  if (hours > 0) {
    return `${hours}h ${minutes}m ${secs}s`;
  }
  if (minutes > 0) {
    return `${minutes}m ${secs}s`;
  }
  return `${secs}s`;
}
