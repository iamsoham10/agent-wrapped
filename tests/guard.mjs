// Test-only subprocess preload. Record actual history probes, not just parser calls.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { relative, resolve, sep, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import net from 'node:net';
import dgram from 'node:dgram';

if (process.env.TEST_TTY === 'yes') {
  process.stdin.isTTY = true;
  process.stdout.isTTY = true;
}
const root = process.cwd();
const send = event => process.send?.(event);
for (const api of [fs, fsp]) {
  for (const name of ['access', 'stat', 'lstat', 'realpath', 'readdir', 'readFile', 'open', 'opendir',
                      'createReadStream', 'exists', 'writeFile', 'appendFile']) {
    for (const method of [name, name + 'Sync']) {
      const original = api[method];
      if (!original) continue;
      api[method] = function (file, ...args) {
        if (file instanceof URL) file = fileURLToPath(file);
        if (typeof file === 'string') {
          const path = relative(root, resolve(file)).split(sep).join('/');
          if (!isAbsolute(path) && path !== '..' && !path.startsWith('../')) send({ method, path });
          else if (/[/\\](?:\.claude|\.gemini|\.codex|share[/\\]opencode|(?:Code|Cursor)[/\\]User|zed[/\\]threads)(?:[/\\]|$)/i.test(file)) {
            send({ forbidden: true });
            throw Error('Outside test home');
          }
          if (process.env.SIMULATE_DENIAL === 'yes' && path.startsWith('.claude/projects')) {
            throw Object.assign(Error('PRIVATE_DENIED_PATH'), { code: 'EACCES' });
          }
        }
        return original.call(this, file, ...args);
      };
    }
  }
}
function network() {
  send({ forbidden: true });
  throw Error('Network disabled for tests');
}
net.Socket.prototype.connect = network;
dgram.createSocket = network;
globalThis.fetch = network;
syncBuiltinESMExports();
