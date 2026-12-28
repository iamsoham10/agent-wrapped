import { writeFileSync } from 'node:fs';
import { render } from '../dist/report/render.js';

const demo = {
  year: 2026, totalSessions: 342, activeDays: 128, longestStreak: 14,
  monthlyPrompts: [83, 134, 110, 176, 96, 154, 204, 139, 178, 290, 180, 103],
  busiestMonth: 9, totalPrompts: 1847,
  topWorkspaces: [
    { name: 'orbit-cli', prompts: 564 },
    { name: 'tiny-renderer', prompts: 417 },
    { name: 'dotfiles', prompts: 202 }
  ]
};
const file = 'agent-wrapped-demo.html';
writeFileSync(file, render(demo));
console.log('Generated ' + file + ' using fictional activity.');
