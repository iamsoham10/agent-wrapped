#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { discover } from './providers/vscode/discover.js';
import { analyze } from './analytics.js';
import { render } from './report/render.js';
import { YEAR } from './types.js';

const usage = `Usage: agent-wrapped [--help | --version]

Preview your ${YEAR} VS Code Chat activity. Confirm to save a private
offline HTML report in this directory. No session data is uploaded.`;

async function save(html: string) {
  for (let n = 1; ; n++) {
    const path = resolve(`agent-wrapped-${YEAR}${n === 1 ? '' : '-' + n}.html`);
    try {
      await writeFile(path, html, { flag: 'wx', mode: 0o600 });
      return path;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
  }
}

async function confirm() {
  if (!process.stdin.isTTY || !process.stdout.isTTY) return false;
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    rl.setPrompt('  Generate your Wrapped? (y/N) ');
    rl.prompt();
    for await (const answer of rl) return /^y(es)?$/i.test(answer.trim());
    return false;
  } finally {
    rl.close();
  }
}

async function main(args: string[]) {
  if (args.length === 1 && args[0] === '--version') {
    console.log(JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version);
    return;
  }
  if (args.length) {
    console.log(usage);
    if (args.length !== 1 || args[0] !== '--help') process.exitCode = 1;
    return;
  }
  console.log(`\n  > AGENT WRAPPED ${YEAR}\n    Your year with AI agents.\n`);
  const { found, sessions, skipped } = await discover();
  if (skipped) console.warn(`  Skipped ${skipped} unreadable, invalid or unsupported items. Counts may be incomplete.`);
  if (!found) {
    console.log('  No accessible VS Code Stable user directory found. Check the default desktop installation.');
    return;
  }
  const stats = analyze(sessions);
  if (!stats) {
    console.log(sessions.length ? `  No visible prompts dated ${YEAR} in retained VS Code Chat history.`
      : '  No readable chats found in the standard VS Code Stable history folders.');
    return;
  }
  console.log(`  ✓ Analyzed retained VS Code Chat history locally.\n`);
  for (const [count, label] of [
    [stats.totalPrompts, 'prompt'], [stats.totalSessions, 'session'], [stats.activeDays, 'active day']
  ] as const) {
    console.log(`  ${count.toLocaleString('en-US').padStart(8)} ${label}${count === 1 ? '' : 's'}`);
  }
  console.log('\n  The private HTML may include workspace names.');
  if (!await confirm()) {
    console.log('  No report saved. Run in an interactive terminal to export.');
    return;
  }
  try {
    const path = await save(render(stats));
    console.log(`\n  ✓ Saved your private report\n  → ${path}\n`);
  } catch {
    console.error('  Could not save the report. Check write access and free space in this directory.');
    process.exitCode = 1;
  }
}

main(process.argv.slice(2)).catch(() => {
  console.error('  Unable to analyze local history. Check your platform and file permissions.');
  process.exitCode = 1;
});
