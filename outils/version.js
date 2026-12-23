// Recalcule la version du mode sans internet d'après le contenu des fichiers.
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const appli = new URL('../appli/', import.meta.url);
export function versionAttendue() {
  const sw = readFileSync(new URL('sw.js', appli), 'utf8').replace(/\r/g, '');
  const fichiers = [...sw.match(/FICHIERS = \[([\s\S]*?)\]/)[1].matchAll(/'([^']+)'/g)].map((m) => (m[1] === './' ? 'index.html' : m[1]));
  const e = createHash('sha256').update(sw.replace(/VERSION = '[^']*'/, ''));
  for (const f of fichiers) e.update(/png$/.test(f) ? readFileSync(new URL(f, appli)) : readFileSync(new URL(f, appli), 'utf8').replace(/\r/g, ''));
  return { sw, fichiers, version: e.digest('hex').slice(0, 10) };
}
if (process.argv[1]?.endsWith('version.js')) {
  const { sw, version } = versionAttendue();
  writeFileSync(new URL('sw.js', appli), sw.replace(/VERSION = '[^']*'/, `VERSION = '${version}'`));
  console.log('version', version);
}
