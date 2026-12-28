import { readFileSync } from 'node:fs';
import type { ShareStats, WrappedStats } from '../types.js';

const asset = (name: string) => readFileSync(new URL(name, import.meta.url), 'utf8');
const fmt = (n: number) => n.toLocaleString('en-US');
const months = ['January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'];

function escapeHtml(text: string) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

export function shareStats(stats: WrappedStats): ShareStats {
  const { year, totalPrompts, totalSessions, activeDays, longestStreak, busiestMonth, monthlyPrompts } = stats;
  return { year, totalPrompts, totalSessions, activeDays, longestStreak, busiestMonth, monthlyPrompts };
}

export function render(stats: WrappedStats): string {
  const safe = shareStats(stats);
  const peak = safe.monthlyPrompts[safe.busiestMonth];
  const chart = safe.monthlyPrompts.map((value, i) =>
    `<li class="${i === safe.busiestMonth ? 'peak' : ''}" title="${months[i]} · ${fmt(value)}">
      <span>${fmt(value)}</span>
      <i style="--ratio:${value / peak}"></i>
      <b>${months[i].slice(0, 3)}</b></li>`).join('');
  const projects = stats.topWorkspaces.map(({ name, prompts }, i) =>
    `<li><span>0${i + 1}</span><strong>${escapeHtml(name)}</strong><b>${fmt(prompts)}</b>
    <i style="width:${prompts / stats.topWorkspaces[0].prompts * 100}%"></i></li>`).join('');
  const values: Record<string, string> = {
    styles: asset('styles.css'), script: asset('share.js'), data: JSON.stringify(safe),
    year: String(safe.year), prompts: fmt(safe.totalPrompts), sessions: fmt(safe.totalSessions),
    days: fmt(safe.activeDays), month: months[safe.busiestMonth], peak: fmt(peak),
    promptLabel: safe.totalPrompts === 1 ? 'prompt' : 'prompts',
    peakLabel: peak === 1 ? 'prompt' : 'prompts',
    streak: fmt(safe.longestStreak), dayLabel: safe.longestStreak === 1 ? 'day' : 'days',
    chart, projects, next: projects ? 'projects' : 'streak'
  };
  let template = asset('template.html');
  if (!projects) template = template.replace(/<!-- projects -->[\s\S]*?<!-- end projects -->/, '');
  // One substitution pass keeps names containing template syntax literal.
  return template.replace(/{{(\w+)}}/g, (_, key) => values[key]);
}
