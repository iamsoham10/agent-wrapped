export const YEAR = 2026;

export const agents = {
  vscode: 'VS Code Chat',
  claude: 'Claude Code',
  codex: 'Codex CLI',
  gemini: 'Gemini CLI',
  opencode: 'OpenCode',
  antigravity: 'Antigravity IDE',
  codexApp: 'Codex app/IDE',
  antigravityApp: 'Antigravity app',
  cursor: 'Cursor',
  zed: 'Zed'
} as const;
export type ProviderId = keyof typeof agents;

export interface ProviderResult {
  provider: ProviderId;
  status: 'success' | 'partial' | 'empty' | 'not-found' | 'unavailable';
  skipped: number;
  sessions: Session[];
  warnings: string[];
}

export interface Provider {
  id: ProviderId;
  name: string;
  locations: string[];
  discover(): Promise<ProviderResult>;
}

export interface Session {
  id: string;
  provider: ProviderId;
  workspaceId?: string;
  workspaceName?: string;
  prompts: { timestamp: number }[];
}

export interface ShareStats {
  year: number;
  totalSessions: number;
  totalPrompts: number;
  activeDays: number;
  monthlyPrompts: number[];
  busiestMonth: number; // zero-based
  longestStreak: number;
}

export interface WrappedStats extends ShareStats {
  agents: AgentStats[];
  workspacePrompts: number;
  topWorkspaces: { name: string; prompts: number }[];
}

export interface AgentStats {
  provider: ProviderId;
  totalSessions: number;
  totalPrompts: number;
  activeDays: number;
}
