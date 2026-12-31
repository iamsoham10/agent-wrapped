#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { ask, requestAccess } from './permissions.js';
import { providers, scan } from './providers/index.js';
import { analyze } from './analytics.js';
import { render } from './report/render.js';
import { YEAR } from './types.js';

const usage = `Usage: agent-wrapped [--help | --version]

Choose local agents to analyze for ${YEAR}. Each run requires interactive
permission before discovery and separate confirmation to save private HTML.
No session data is uploaded.`;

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
  const approved = await requestAccess(providers());
  if (!approved.length) {
    console.log('  No session history accessed. No report saved.');
    return;
  }
  console.log('\n  Reading approved session history...');
  const results = await scan(approved);
  const stats = analyze(results.flatMap(result => result.sessions));
  results.forEach(({ provider, status, skipped, warnings }, index) => {
    const count = stats?.agents.find(a => a.provider === provider)?.totalSessions ?? 0;
    const label = count ? count + (count === 1 ? ' session' : ' sessions')
      : status === 'unavailable' ? 'Unavailable'
      : status === 'not-found' ? 'No history found' : 'No qualifying activity';
    console.log('  ' + approved[index].name.padEnd(20) + label);
    if (skipped) console.warn('    Skipped ' + skipped + ' items. Counts may be incomplete.');
    for (const warning of warnings) console.warn('    ' + warning);
  });
  if (!stats) {
    console.log(`  No visible prompts dated ${YEAR} in readable, approved history.`);
    return;
  }
  console.log('\n  ✓ Analyzed retained activity locally.\n');
  for (const [count, label] of [
    [stats.totalPrompts, 'prompt'], [stats.totalSessions, 'session'],
    [stats.activeDays, 'active day'], [stats.agents.length, 'active agent']
  ] as const) {
    console.log(`  ${count.toLocaleString('en-US').padStart(8)} ${label}${count === 1 ? '' : 's'}`);
  }
  console.log('\n  The private HTML may include workspace names.');
  if (!/^y(es)?$/i.test((await ask('  Generate your Wrapped? (y/N) ')).trim())) {
    console.log('  No report saved.');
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
