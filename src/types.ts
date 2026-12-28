export const YEAR = 2026;

export interface Session {
  id: string;
  provider: 'vscode';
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
  topWorkspaces: { name: string; prompts: number }[];
}
