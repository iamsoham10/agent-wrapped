import { writeFileSync } from 'node:fs';
import { render } from '../dist/report/render.js';

const demo = {
  year: 2026, totalSessions: 342, activeDays: 128, longestStreak: 14,
  monthlyPrompts: [83, 134, 110, 176, 96, 154, 204, 139, 178, 290, 180, 103],
  busiestMonth: 9, totalPrompts: 1847, workspacePrompts: 1628,
  agents: [
    { provider: 'claude', totalPrompts: 641, totalSessions: 117, activeDays: 77 },
    { provider: 'codex', totalPrompts: 465, totalSessions: 90, activeDays: 56 },
    { provider: 'vscode', totalPrompts: 331, totalSessions: 62, activeDays: 49 },
    { provider: 'gemini', totalPrompts: 202, totalSessions: 37, activeDays: 33 },
    { provider: 'opencode', totalPrompts: 130, totalSessions: 23, activeDays: 20 },
    { provider: 'antigravity', totalPrompts: 78, totalSessions: 13, activeDays: 11 }
  ],
  topWorkspaces: [
    { name: 'orbit-cli', prompts: 564 },
    { name: 'tiny-renderer', prompts: 417 },
    { name: 'dotfiles', prompts: 202 }
  ]
};
const file = 'agent-wrapped-demo.html';
writeFileSync(file, render(demo));
console.log('Generated ' + file + ' using fictional activity.');
