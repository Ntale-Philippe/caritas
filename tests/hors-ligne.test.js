import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { versionAttendue } from '../outils/version.js';

test('tous les fichiers de l\'appli sont gardés sur l\'appareil, et la version est à jour', () => {
  const { sw, fichiers, version } = versionAttendue();
  const tous = readdirSync(new URL('../appli/', import.meta.url), { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile()).map((f) => `${f.parentPath.replaceAll('\\', '/').split('/appli').at(-1)}/${f.name}`.replace(/^\/+/, ''))
    .filter((f) => f !== 'sw.js' && !f.endsWith('.md'));
  assert.deepEqual([...fichiers].sort(), tous.sort());
  assert.ok(sw.includes(`VERSION = '${version}'`), 'lancer « npm run version »');
});
