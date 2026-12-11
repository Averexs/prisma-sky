// Copies things the site shares with the app — screenshots, the changelog and
// the current version — so the website never drifts from the project.
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const site = join(dirname(fileURLToPath(import.meta.url)), '..');
const repo = join(site, '..');

// screenshots
const shots = join(site, 'src/assets/screenshots');
mkdirSync(shots, { recursive: true });
for (const f of readdirSync(join(repo, 'docs/screenshots'))) {
  if (f.endsWith('.png')) copyFileSync(join(repo, 'docs/screenshots', f), join(shots, f));
}
copyFileSync(join(repo, 'extras/raspberry-pi-splash/splash-1920x1080.png'), join(shots, 'pi-splash.png'));

// version
const { version } = JSON.parse(readFileSync(join(repo, 'package.json'), 'utf8'));
mkdirSync(join(site, 'src/data'), { recursive: true });
writeFileSync(join(site, 'src/data/version.json'), JSON.stringify({ version }) + '\n');

// changelog page
let log = readFileSync(join(repo, 'CHANGELOG.md'), 'utf8');
log = log.replace(/^# .*\n+/, '');                       // the page has its own title
log = log.replace(/^All notable changes.*\n+/m, '');
writeFileSync(join(site, 'src/content/docs/changelog.md'),
  `---\ntitle: Changelog\ndescription: Every Prisma Sky release and what changed.\neditUrl: https://github.com/Averexs/prisma-sky/edit/main/CHANGELOG.md\n---\n\n` +
  `New versions are published automatically. To update, run \`docker compose pull && docker compose up -d\`. ` +
  `The version you're running is shown at the bottom of the admin console's menu.\n\n` + log);
console.log(`synced: version ${version}, ${readdirSync(shots).length} screenshots, changelog`);
