// Prépare les fichiers à donner : l'appli vide, et rien d'autre du dossier.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { versionAttendue } from './version.js';
const m = { exports: {} };
new Function('module', 'exports', readFileSync(new URL('../appli/lib/jszip.min.js', import.meta.url), 'utf8'))(m, m.exports);
const { sw, fichiers, version } = versionAttendue();
if (!sw.includes(`VERSION = '${version}'`)) throw new Error('Lance d\'abord « npm run version ».');
const lire = (f) => readFileSync(new URL(`../${f}`, import.meta.url));
const appli = [...fichiers, 'sw.js', 'lib/jszip-LICENCE.md'];
async function fabriquer(dossier, nom, contenu) {
  const zip = new m.exports();
  for (const [f, octets] of contenu) zip.file(f, octets, { createFolders: false });
  const ou = new URL(`../${dossier}/`, import.meta.url);
  mkdirSync(ou, { recursive: true });
  writeFileSync(new URL(encodeURIComponent(nom), ou), await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }));
  console.log(`${dossier}/${nom} : ${contenu.length} fichiers, version ${version}`);
}

/** Icône Windows : un en-tête de 22 octets devant l'image PNG. */
function ico(png) {
  const t = Buffer.alloc(22);
  t.writeUInt16LE(1, 2); t.writeUInt16LE(1, 4);
  t[6] = png.readUInt32BE(16) % 256; t[7] = png.readUInt32BE(20) % 256;
  t.writeUInt16LE(1, 10); t.writeUInt16LE(32, 12);
  t.writeUInt32LE(png.length, 14); t.writeUInt32LE(22, 18);
  return Buffer.concat([t, png]);
}

// Pour un site internet.
await fabriquer('mise-en-ligne', 'repas-chauds.zip', appli.map((f) => [f, lire(`appli/${f}`)]));
// Pour une clé USB : s'installe sans internet.
await fabriquer('a-envoyer', 'Repas chauds.zip', [
  ...["Installer Repas chauds.cmd", "Lire d'abord.txt"].map((f) => [`Repas chauds/${f}`, lire(`outils/installation/${f}`)]),
  ['Repas chauds/fichiers/installer.ps1', lire('outils/installation/installer.ps1')],
  ['Repas chauds/fichiers/icone.ico', ico(lire('appli/icones/icone-192.png'))],
  ...appli.map((f) => [`Repas chauds/fichiers/appli/${f}`, lire(`appli/${f}`)]),
]);
