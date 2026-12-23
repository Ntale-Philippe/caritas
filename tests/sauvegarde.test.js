import test from 'node:test';
import assert from 'node:assert/strict';
import { creerSauvegarde, lireSauvegarde, ErreurSauvegarde } from '../appli/js/sauvegarde.js';
import { JSZip } from './fiche-inventee.js';

const tout = () => ({
  fiches: [{ mois: '2026-12', personnes: [{ id: 'L8', nom: 'A' }, { id: 'N1', nom: 'B' }] }],
  fichiers: [{ mois: '2026-12', donnees: new Uint8Array([1, 2, 3]).buffer }],
  listes: [{ cle: '2026-12-22|midi', mois: '2026-12', date: '2026-12-22', repas: 'midi', ids: ['N1', 'L8'], confirmee: true, papier: 3, raison: 'nom écrit deux fois' }],
  reglages: [{ nom: 'mois', valeur: '2026-12' }],
});
test('sauvegarder puis relire : tout est là, dans le même ordre', async () => {
  const { date, ...r } = await lireSauvegarde(await creerSauvegarde(tout(), JSZip), JSZip);
  assert.deepEqual(new Uint8Array(r.fichiers[0].donnees), new Uint8Array([1, 2, 3]));
  assert.deepEqual({ ...r, fichiers: 0 }, { ...tout(), fichiers: 0 });
});
test('sauvegarde abîmée ou autre fichier : refusé', async () => {
  await assert.rejects(lireSauvegarde(new Uint8Array([9]), JSZip), ErreurSauvegarde);
  const t = tout(); t.listes[0].ids.push('INCONNU');
  await assert.rejects(lireSauvegarde(await creerSauvegarde(t, JSZip), JSZip), /abîmée/);
  // un seul octet abîmé pendant l'envoi
  const s = await creerSauvegarde({ ...tout(), fichiers: [{ mois: '2026-12', donnees: new Uint8Array(5000).map((_, i) => (i * i) % 251).buffer }] }, JSZip);
  const bon = await lireSauvegarde(s, JSZip);
  let refus = 0;
  for (let i = 60; i < s.length - 400; i += 37) { const x = s.slice(); x[i] ^= 1;
    // soit elle est refusée, soit l'octet ne servait à rien et tout est identique
    try { assert.deepEqual(await lireSauvegarde(x, JSZip), bon, `octet ${i}`); } catch (e) { if (!(e instanceof ErreurSauvegarde)) throw e; refus++; }
  }
  assert.ok(refus > 5, `${refus} refus`);
  const z = await JSZip.loadAsync(await creerSauvegarde(tout(), JSZip)); z.remove('fiches/2026-12.xlsx');
  await assert.rejects(lireSauvegarde(await z.generateAsync({ type: 'uint8array' }), JSZip), /abîmée/);
});
