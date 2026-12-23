// Sauvegarde complète : fiches Excel d'origine, personnes, repas dans l'ordre de
// saisie, confirmations et raisons, dans un seul fichier.
import { REPAS } from './excel.js';

export class ErreurSauvegarde extends Error {}
const FORMAT = 'repas-caritas';

export async function creerSauvegarde({ fiches, fichiers, listes, reglages }, JSZip, date = new Date()) {
  const zip = new JSZip();
  zip.file('donnees.json', JSON.stringify({ format: FORMAT, version: 1, date: date.toISOString(), fiches, listes, reglages }));
  for (const f of fichiers) zip.file(`fiches/${f.mois}.xlsx`, f.donnees);
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

/** Lit et vérifie une sauvegarde AVANT de toucher aux données de l'appareil. */
export async function lireSauvegarde(donnees, JSZip) {
  let d;
  let zip;
  try {
    zip = await JSZip.loadAsync(donnees, { checkCRC32: true });
    d = JSON.parse(await zip.file('donnees.json').async('string'));
  } catch { throw new ErreurSauvegarde("Ce fichier n'est pas une sauvegarde de l'appli."); }
  if (d.format !== FORMAT) throw new ErreurSauvegarde("Ce fichier n'est pas une sauvegarde de l'appli.");
  if (d.version > 1) throw new ErreurSauvegarde("Cette sauvegarde vient d'une appli plus récente. Mets d'abord l'appli à jour.");
  const abimee = new ErreurSauvegarde("Cette sauvegarde est abîmée. Rien n'a été changé dans l'appli.");
  const fichiers = [];
  try {
    const connus = new Map();
    for (const f of d.fiches) {
      if (!/^\d{4}-\d{2}$/.test(f.mois)) throw abimee;
      connus.set(f.mois, new Set(f.personnes.map((p) => p.id)));
      fichiers.push({ mois: f.mois, donnees: await zip.file(`fiches/${f.mois}.xlsx`).async('arraybuffer') });
    }
    for (const l of d.listes) {
      const ids = connus.get(l.mois);
      if (l.cle !== `${l.date}|${l.repas}` || !REPAS.includes(l.repas) || !l.ids.every((id) => ids.has(id)) || new Set(l.ids).size !== l.ids.length
        || !(l.papier === null || Number.isInteger(l.papier)) || typeof l.raison !== 'string' || typeof l.confirmee !== 'boolean') throw abimee;
    }
    if (!d.fiches.length || !Array.isArray(d.reglages)) throw abimee;
  } catch { throw abimee; }
  return { date: d.date, fiches: d.fiches, fichiers, listes: d.listes, reglages: d.reglages };
}
