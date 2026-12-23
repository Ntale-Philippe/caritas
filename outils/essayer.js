// Ouvre l'appli sur cet ordinateur, sans rien mettre en ligne.
// Avec « --telephone », elle est aussi visible sur le même Wi-Fi.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { fileURLToPath } from 'node:url';
import { join, extname, normalize, sep } from 'node:path';

const dossier = fileURLToPath(new URL('../appli/', import.meta.url));
const wifi = process.argv.includes('--telephone');
const port = +(process.env.PORT ?? 8026);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.md': 'text/plain; charset=utf-8' };

createServer(async (req, res) => {
  try {
    const chemin = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const fichier = normalize(join(dossier, chemin.endsWith('/') ? `${chemin}index.html` : chemin));
    if (!fichier.startsWith(dossier.endsWith(sep) ? dossier : dossier + sep)) throw new Error();
    const contenu = await readFile(fichier);
    res.writeHead(200, { 'Content-Type': TYPES[extname(fichier)] ?? 'application/octet-stream', 'Cache-Control': 'no-cache' }).end(contenu);
  } catch { res.writeHead(404).end(); }
}).on('error', (e) => { console.log(e.code === 'EADDRINUSE' ? "L'appli est déjà ouverte dans une autre fenêtre." : e.message); process.exit(1); })
  .listen(port, wifi ? '0.0.0.0' : '127.0.0.1', () => {
    console.log(`\n  Sur cet ordinateur : http://localhost:${port}`);
    if (wifi) {
      const adresses = Object.values(networkInterfaces()).flat().filter((i) => i.family === 'IPv4' && !i.internal && !i.address.startsWith('169.254'));
      for (const a of adresses) console.log(`  Sur le téléphone (même Wi-Fi) : http://${a.address}:${port}`);
    }
    console.log('\n  Laisse cette fenêtre ouverte. Ferme-la pour arrêter.\n');
  });
