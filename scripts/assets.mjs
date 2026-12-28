import { chmodSync, copyFileSync } from 'node:fs';

for (const file of ['template.html', 'styles.css', 'share.js']) {
  copyFileSync('src/report/' + file, 'dist/report/' + file);
}
chmodSync('dist/cli.js', 0o755);
