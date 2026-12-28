import { YEAR, type Session, type WrappedStats } from './types.js';

export function analyze(sessions: Session[]): WrappedStats | undefined {
  const days = new Set<number>();
  const monthlyPrompts = Array<number>(12).fill(0);
  const workspaces = new Map<string, { name: string; prompts: number }>();
  let totalSessions = 0;
  let totalPrompts = 0;

  for (const session of sessions) {
    let count = 0;
    for (const { timestamp } of session.prompts) {
      const date = new Date(timestamp);
      if (date.getFullYear() !== YEAR) continue;
      const month = date.getMonth();
      monthlyPrompts[month]++;
      // Map local dates to integer calendar days so DST cannot break a streak.
      days.add(Date.UTC(YEAR, month, date.getDate()) / 86400000);
      count++;
    }
    if (!count) continue;
    totalSessions++;
    totalPrompts += count;
    if (session.workspaceId && session.workspaceName) {
      const item = workspaces.get(session.workspaceId) ?? { name: session.workspaceName, prompts: 0 };
      item.prompts += count;
      workspaces.set(session.workspaceId, item);
    }
  }
  if (!totalPrompts) return;
  let longestStreak = 0;
  let streak = 0;
  let previous = -1;
  for (const day of [...days].sort((a, b) => a - b)) {
    streak = day === previous + 1 ? streak + 1 : 1;
    longestStreak = Math.max(longestStreak, streak);
    previous = day;
  }
  return {
    year: YEAR, totalSessions, totalPrompts, activeDays: days.size, monthlyPrompts,
    busiestMonth: monthlyPrompts.indexOf(Math.max(...monthlyPrompts)), longestStreak,
    topWorkspaces: [...workspaces.values()]
      .sort((a, b) => b.prompts - a.prompts || a.name.localeCompare(b.name, 'en'))
      .slice(0, 3)
  };
}
