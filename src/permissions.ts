import { createInterface } from 'node:readline';
import type { Provider } from './types.js';

export function selectProviders(answer: string, providers: Provider[]): Provider[] {
  const input = answer.trim();
  if (/^y(es)?$/i.test(input)) return providers;
  if (!input || /^n(o)?$/i.test(input)) return [];
  const indexes = input.split(',').map(item => item.trim());
  if (!indexes.every(i => /^[1-9]\d*$/.test(i) && Number(i) <= providers.length)) {
    console.log('  Invalid selection. Choose only numbers from the list.');
    return [];
  }
  return providers.filter((_, index) => indexes.includes(String(index + 1)));
}

export async function ask(question: string): Promise<string> {
  if (!process.stdin.isTTY || !process.stdout.isTTY) return '';
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return await new Promise<string>(resolve => {
      rl.once('SIGINT', () => resolve(''));
      rl.once('close', () => resolve(''));
      rl.question(question, resolve);
    });
  } finally {
    rl.close();
  }
}

export async function requestAccess(providers: Provider[]) {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    console.log('  Run in an interactive terminal to grant access.');
    return [];
  }
  console.log('  Allow read-only access to local session history for this run?');
  console.log('  Processing stays on this machine. No uploads or changes to session files.\n');
  providers.forEach(({ name, locations }, index) => {
    console.log('  [' + (index + 1) + '] ' + name.padEnd(17) + locations.join(', '));
  });
  console.log('\n  Codex CLI and app/IDE share folders. Session headers identify the selected source.');
  console.log('\n  y = all    1,3 = selected sources    n = cancel');
  return selectProviders(await ask('  Your selection [N]: '), providers);
}
