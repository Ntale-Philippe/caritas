// Prépare le fichier à mettre en ligne : l'appli vide, et rien d'autre du dossier.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { versionAttendue } from './version.js';
const m = { exports: {} };
new Function('module', 'exports', readFileSync(new URL('../appli/lib/jszip.min.js', import.meta.url), 'utf8'))(m, m.exports);
const { sw, fichiers, version } = versionAttendue();
if (!sw.includes(`VERSION = '${version}'`)) throw new Error('Lance d\'abord « npm run version ».');
const zip = new m.exports();
for (const f of [...fichiers, 'sw.js', 'lib/jszip-LICENCE.md']) zip.file(f, readFileSync(new URL(`../appli/${f}`, import.meta.url)), { createFolders: false });
const dossier = new URL('../mise-en-ligne/', import.meta.url);
mkdirSync(dossier, { recursive: true });
writeFileSync(new URL('repas-chauds.zip', dossier), await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }));
console.log(`mise-en-ligne/repas-chauds.zip : ${Object.keys(zip.files).length} fichiers, version ${version}`);
