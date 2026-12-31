import test from 'node:test';
import assert from 'node:assert/strict';
import { render, shareStats } from '../dist/report/render.js';
import { analyze } from '../dist/analytics.js';

const stats = analyze([{ provider: 'vscode', id: 'session', workspaceName: 'PRIVATE</script><img src=x>{{data}}', workspaceId: 'internal-id',
  prompts: [{timestamp: new Date(2026, 5, 1).getTime()}] }]);

test('offline report escapes labels and exposes only allowlisted numbers to scripts', () => {
  const html = render({ ...stats, secret: 'PRIVATE-SECRET' });
  assert.match(html, /PRIVATE&lt;\/script&gt;&lt;img src=x&gt;{{data}}/);
  assert.doesNotMatch(html, /internal-id|PRIVATE-SECRET|<img|<script src|https?:\/\//);
  assert.match(html, /default-src 'none'/);
  const script = html.split('<script>')[1].split('</script>')[0];
  assert.doesNotMatch(script, /PRIVATE|topWorkspaces/);
  assert.equal(Object.keys(shareStats(stats)).length, 7);
  assert.match(script, /image\/png/);
});

test('without workspace names, the story skips the private chapter', () => {
  const html = render({ ...stats, topWorkspaces: [] });
  assert.doesNotMatch(html, /id="projects"|href="#projects"|{{\w+}}/);
  assert.match(html, /href="#streak"/);
  assert.match(html, /<span>1<\/span> prompt\./);
  assert.match(html, /hit 1 prompt\./);
  assert.match(html, /Your year with <span>VS Code Chat/);
});
