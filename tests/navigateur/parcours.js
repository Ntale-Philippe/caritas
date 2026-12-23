// Essaie l'appli comme un utilisateur, avec une fiche inventée.
// Usage : node tests/navigateur/parcours.js   (captures dans essais/captures)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ouvrirChrome, pause } from './chrome.js';
import { fabriquerFiche, nomInvente, JSZip } from '../fiche-inventee.js';
import { lireFiche } from '../../appli/js/excel.js';

const racine = fileURLToPath(new URL('../../', import.meta.url));
const photos = join(racine, 'essais', 'captures');
rmSync(photos, { recursive: true, force: true });
mkdirSync(photos, { recursive: true });
const tmp = mkdtempSync(join(tmpdir(), 'repas-'));
const [profil, dl, neuf] = ['profil', 'telechargements', 'autre-telephone'].map((d) => join(tmp, d));
const fiche = join(tmp, 'fiche-inventee.xlsx');
writeFileSync(fiche, await fabriquerFiche());

const PORT = 8027;
const URL_APPLI = `http://localhost:${PORT}/`;
const demarrer = async () => { const s = spawn(process.execPath, [join(racine, 'outils/essayer.js')], { env: { ...process.env, PORT }, stdio: 'ignore' }); for (let i = 0; i < 50; i++) { try { await fetch(URL_APPLI); return s; } catch { await pause(100); } } throw new Error('serveur'); };
const fini = [];
const etape = async (nom, fn) => { const t = Date.now(); try { await fn(); } catch (e) { console.log(`✖ ${nom}\n${e.stack}`); await c?.photo(join(photos, 'ERREUR.png')).catch(() => {}); throw e; } fini.push(nom); console.log(`✔ ${nom} (${Date.now() - t} ms)`); };
const attendreFichier = async (debut) => { for (let i = 0; i < 100; i++) { const f = readdirSync(dl).filter((n) => n.startsWith(debut) && !n.endsWith('.crdownload')).sort().at(-1); if (f) return join(dl, f); await pause(100); } throw new Error(`pas de fichier « ${debut} »`); };
const vider = () => { for (const f of readdirSync(dl)) rmSync(join(dl, f)); };

let serveur = await demarrer();
let c = await ouvrirChrome(profil, dl);
const photo = (n) => c.photo(join(photos, `${n}.png`));
const voir = async (t) => c.jusqua(`document.body.innerText.replace(/\\s+/g,' ').includes(${JSON.stringify(t)})`, t);
const compteur = () => c.js("+document.querySelector('.compteur').textContent");
const pointer = async (nom) => { const n = await compteur(); await c.js("document.querySelector('#nom').focus()"); await c.taper(nom); await c.toucher(nom); await c.jusqua(`+document.querySelector('.compteur').textContent === ${n + 1}`, `${nom} pointé`); };
const jour = async (n) => { await c.js(`document.querySelectorAll('.jour')[${n - 1}].scrollIntoView({inline:'center'})`); await c.toucher(`css:.jour:nth-child(${n})`); };
/** Rien ne dépasse sur le côté, textes ≥ 16 px, boutons ≥ 48 px. */
const lisible = async (ou) => {
  const d = await c.js(`(() => { const r = []; if (document.documentElement.scrollWidth > innerWidth) r.push('déborde ' + document.documentElement.scrollWidth);
    for (const e of document.querySelectorAll('#ecran *')) { if (!e.offsetParent || e.closest('svg')) continue; const s = getComputedStyle(e);
      if ([...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && parseFloat(s.fontSize) < 16) r.push('petit texte: ' + e.textContent.slice(0, 30));
      if (e.matches('button,summary,input:not([type=radio]),.choix label') && e.getBoundingClientRect().height < 47.5) r.push('trop bas: ' + (e.innerText || e.id)); } return [...new Set(r)]; })()`);
  assert.deepEqual(d, [], ou);
};
const visible = (sel) => c.js(`(() => { const z = document.querySelector('.resultats').getBoundingClientRect(); return [...document.querySelectorAll(${JSON.stringify(sel)})].filter((e) => { const r = e.getBoundingClientRect(); return r.top >= z.top - 1 && r.bottom <= Math.min(z.bottom, innerHeight) + 1; }).length; })()`);

try {
  await c.taille(360, 740);
  await etape('première ouverture : un seul bouton', async () => {
    await c.aller(URL_APPLI);
    await voir('Importer ma fiche Excel');
    assert.equal(await c.js("document.querySelectorAll('.bouton').length"), 1);
    await voir('prête à marcher sans internet');
    await lisible('première ouverture');
    await photo('01-premiere-ouverture');
  });
  await etape('mauvais fichier : message simple', async () => {
    const f = join(tmp, 'faux.xlsx'); writeFileSync(f, 'bonjour');
    await c.choisir('Importer ma fiche', f);
    await voir("n'est pas une fiche Excel");
  });
  await etape('importer la fiche', async () => {
    await c.choisir('Importer ma fiche', fiche);
    await voir('335 personnes');
    await voir('Mercredi 23 décembre'.toLowerCase().slice(1));
    await lisible('accueil');
    await photo('02-accueil');
    await jour(21);
    await voir('À confirmer');
    await photo('03-accueil-jour-a-confirmer');
  });
  await etape('pointer : curseur prêt, clavier gardé, message et compteur', async () => {
    await jour(22);
    await c.toucher('css:.case.midi', { fois: 2 }); // double appui : ne pointe personne
    await pause(500);
    assert.equal(await compteur(), 0);
    assert.equal(await c.js('document.activeElement.id'), 'nom');
    await c.taille(360, 340); // clavier ouvert
    await c.taper('zoriba');
    assert.ok(await visible('.personne') >= 2, 'au moins 2 noms visibles avec le clavier');
    await lisible('pointage clavier ouvert');
    await photo('04-pointage-clavier-ouvert');
    await c.js("document.querySelector('#nom').value=''; document.querySelector('#nom').dispatchEvent(new Event('input'))");
    await pointer(nomInvente(3));
    assert.equal(await c.js('document.activeElement.id'), 'nom', 'le clavier reste ouvert');
    assert.equal(await c.js("document.querySelector('#nom').value"), '');
    await voir(`1. ${nomInvente(3)}, pointé`);
    await photo('05-pointage-message');
  });
  await etape('déjà pointé : pas compté deux fois ; double appui : une seule personne', async () => {
    await c.taper(nomInvente(3));
    await voir('Déjà pointé');
    await c.toucher(nomInvente(3));
    await voir('est déjà pointé (n° 1)');
    assert.equal(await compteur(), 1);
    
    await c.toucher('css:.personne', { fois: 2 });
    await pause(500);
    assert.equal(await compteur(), 2);
    await c.toucher('Annuler');
    await c.jusqua("+document.querySelector('.compteur').textContent === 1");
  });
  await etape('annuler, petites fautes et fin du téléphone', async () => {
    await c.taper('filipe zorriba');
    assert.match(await c.js("document.querySelector('.personne .nom').textContent"), /ZORIBA .* Philippe/);
    await c.js("document.querySelector('#nom').value=''");
    await c.taper('0077'); // fin du numéro 800000077
    assert.equal(await c.js("document.querySelectorAll('.personne').length"), 1);
    assert.equal(await c.js("document.querySelector('.personne .nom').textContent"), nomInvente(77));
    await c.taille(360, 740);
    await photo('06-recherche-telephone');
    await c.touche('Enter', 13);
    await c.jusqua("+document.querySelector('.compteur').textContent === 2");
    
  });
  await etape('nouveau nom : noms proches, puis ajout', async () => {
    await c.taper('TANDRICO BOSSANGO');
    await c.toucher('Ajouter ce nom');
    await voir("C'est peut-être");
    await lisible('nouveau nom');
    await photo('07-nouveau-nom-proches');
    await c.toucher('css:[data-action=retour]');
    await c.jusqua("document.querySelector('#nom').value === 'TANDRICO BOSSANGO'");
    await c.js("document.querySelector('#nom').value=''; document.querySelector('#nom').dispatchEvent(new Event('input'))");
    await c.taper('VUKANGI DELORME');
    await voir('Aucun nom ne correspond');
    await photo('08-aucun-nom');
    await c.toucher('Ajouter ce nom');
    await c.toucher('Sexe, âge');
    await c.toucher('Femme');
    await c.js("document.querySelector('#tel').focus()"); await c.taper('0800 777 888');
    await lisible('nouveau nom ouvert');
    await photo('09-nouveau-nom-details');
    await c.toucher('css:[data-action=ajouter]');
    await voir('3. VUKANGI DELORME, ajouté et pointé');
    await c.toucher('Annuler');
    await voir("n'est plus dans la liste");
    await c.taper('VUKANGI'); await voir('Aucun nom ne correspond');
    await c.taper(' DELORME'); await c.toucher('Ajouter ce nom'); await c.toucher('css:[data-action=ajouter]');
    await voir('3. VUKANGI DELORME, ajouté et pointé');
    
  });
  await etape('Entrée ne pointe que si un seul nom est possible', async () => {
    const [a] = [nomInvente(3)].map((x) => x.split(' ')[0]);
    await c.taper(a); await c.touche('Enter', 13); await pause(300);
    assert.equal(await compteur(), 3);
    await c.js("document.querySelector('#nom').value=''; document.querySelector('#nom').dispatchEvent(new Event('input'))");
  });
  const attendus = [3, 77].map(nomInvente).concat('VUKANGI DELORME');
  await etape('le téléphone s\'éteint au milieu : compteur et ordre gardés, sans internet', async () => {
    for (const i of [150, 20, 99]) { await pointer(nomInvente(i)); attendus.push(nomInvente(i)); }
    serveur.kill(); // plus de serveur = plus d'internet
    await c.tuer();
    c = await ouvrirChrome(profil, dl);
    await c.taille(360, 740);
    await c.aller(URL_APPLI);
    await jour(22);
    await voir('6 personnes');
    await c.toucher('css:.case.midi');
    assert.equal(await compteur(), 6);
    await c.toucher('Voir les pointés');
    assert.deepEqual(await c.js("[...document.querySelectorAll('.personne .nom')].map((e) => e.textContent)"), attendus);
    await lisible('liste');
    await photo('10-voir-les-pointes');
  });
  await etape('retirer puis annuler : même place', async () => {
    await c.toucher(`css:.personnes li:nth-child(2) .retirer`, { fois: 2 }); // double appui : une seule retirée
    await pause(400);
    assert.equal(await compteur(), 5);
    await c.toucher('Annuler');
    await c.jusqua("+document.querySelector('.compteur').textContent === 6");
    assert.deepEqual(await c.js("[...document.querySelectorAll('.personne .nom')].map((e) => e.textContent)"), attendus);
    await c.toucher("Ajouter quelqu'un");
  });
  await etape('63 pointés, 64 sur le papier : il manque 1, confirmé avec une raison', async () => {
    const t = Date.now(); let n = 6;
    for (let i = 160; n < 63; i++, n++) await pointer(nomInvente(i));
    console.log(`   57 noms de suite en ${Math.round((Date.now() - t) / 1000)} s (dont l'attente contre le double appui)`);
    await c.taille(360, 640);
    await c.toucher("J'ai terminé");
    await voir('63 personnes pointées');
    await voir('Est-ce le même nombre que sur ta liste papier ?');
    await lisible('fin');
    await photo('11-fin-de-liste');
    await c.toucher("Non, ce n'est pas pareil");
    await c.taper('64');
    await photo('12-nombre-du-papier');
    await c.toucher('Comparer');
    await voir('Il manque 1 personne');
    await lisible('écart');
    await photo('13-il-manque-1');
    await c.toucher('Confirmer quand même');
    await lisible('raison');
    await photo('14-raison');
    await c.toucher('Nom écrit deux fois');
    await voir('Midi confirmé : 63 personnes');
    await voir('Papier : 64 (nom écrit deux fois)');
    await c.taille(360, 740);
    await photo('15-accueil-confirme-avec-raison');
    assert.ok(await c.js('history.state.n === history.state.accueil'), 'retour ne ramène pas dans une étape finie');
    await c.recharger(); await jour(22);
    await c.toucher('css:.case.midi'); await c.toucher("J'ai terminé"); await c.toucher("Non, ce n'est pas pareil"); await c.taper('70'); await c.toucher('Comparer');
    await voir('Il manque 7 personnes');
    await c.aller(`${URL_APPLI}?x#/jour/2026-12-22`);
    await voir('63 personnes À confirmer'); // un autre nombre du papier annule la confirmation
    await c.toucher('css:.case.midi'); await c.toucher("J'ai terminé"); await c.toucher("Non, ce n'est pas pareil"); await c.taper('64'); await c.toucher('Comparer');
    await c.toucher('Confirmer quand même', { fois: 2 }); await voir('Pourquoi le nombre'); await c.toucher('Nom écrit deux fois');
    await voir('Papier : 64 (nom écrit deux fois)');
  });
  await etape('retirer une personne d\'une liste confirmée : à confirmer de nouveau', async () => {
    await c.toucher('css:.case.midi');
    await voir('Raison : nom écrit deux fois');
    await photo('16-liste-confirmee');
    await c.toucher('css:.retirer');
    await voir('à confirmer de nouveau');
    await c.toucher('css:[data-action=retour]');
    await voir('62 personnes À confirmer');
  });
  await etape('64 pointés, 64 sur le papier : confirmé ; une personne en trop', async () => {
    await c.toucher('css:.case.midi');
    await pointer(nomInvente(300)); await pointer(nomInvente(301));
    await c.toucher("J'ai terminé");
    await voir('64 personnes pointées');
    await c.toucher("Non, ce n'est pas pareil"); await c.taper('63'); await c.toucher('Comparer');
    await voir('Il y a 1 personne en trop');
    await c.toucher('Vérifier la liste');
    await voir("Ajouter quelqu'un");
    await c.toucher("J'ai terminé");
    await voir('64 personnes pointées');
    await c.toucher('Oui, confirmer');
    await voir('Midi confirmé : 64 personnes');
    await voir('Confirmé');
    assert.ok(!(await c.texte()).includes('Papier :'));
  });
  await etape('liste vide : impossible à confirmer', async () => {
    await c.toucher('css:.case.soir');
    await c.toucher("J'ai terminé");
    await voir('Tu ne peux pas confirmer une liste vide');
    assert.ok(!(await c.texte()).includes('Oui, confirmer'));
    await c.toucher('css:[data-action=retour]'); await c.toucher('css:[data-action=retour]');
  });
  await etape('pointer le 31 décembre (soir), et le matin', async () => {
    await jour(31);
    await voir("Ce jour n'est pas encore arrivé");
    await c.toucher('css:.case.soir');
    await pointer(nomInvente(1)); await pointer(nomInvente(2));
    await photo('17-pointage-soir');
    await c.toucher('css:[data-action=retour]');
    await c.toucher('css:.case.matin');
    await pointer(nomInvente(1));
    await photo('18-pointage-matin');
    await c.toucher('css:[data-action=retour]');
    await voir('2 personnes');
  });
  let exporte;
  await etape('exporter sans internet : avertissement, fichier juste, explication WhatsApp', async () => {
    await c.toucher("Exporter l'Excel");
    await voir('Du 1er au 4 décembre : matin, midi, soir');
    await voir('Le 31 décembre : matin, soir');
    await lisible('export');
    await photo('19-export-avertissement');
    await c.toucher('Exporter quand même');
    await voir('Excel enregistré');
    await lisible('fichier');
    await photo('20-export-fait');
    exporte = await attendreFichier('Fiche de pointage');
    assert.ok((await c.texte()).includes(exporte.split(/[\\/]/).at(-1)), 'le nom affiché est celui du fichier');
    const f = await lireFiche(readFileSync(exporte), JSZip);
    assert.equal(f.personnes.length, 336);
    assert.equal(f.personnes.at(-1).nom, 'VUKANGI DELORME');
    assert.equal(f.repas['2026-12-22'].midi.length, 64);
    assert.equal(f.repas['2026-12-31'].soir.length, 2);
    await c.toucher("Retour à l'accueil");
    await voir('Dernier export : mercredi 23 décembre');
  });
  let sauvegarde;
  await etape('sauvegarder', async () => {
    await c.toucher('Autres fiches et sauvegarde');
    await lisible('autres');
    await photo('21-autres-fiches');
    await c.toucher('Sauvegarder');
    await voir('contient des noms et des numéros de téléphone');
    await photo('22-sauvegarder');
    await c.toucher('css:.bouton.fort');
    await voir('Sauvegarde enregistrée');
    await photo('23-sauvegarde-faite');
    sauvegarde = await attendreFichier('Sauvegarde');
    await c.toucher("Retour à l'accueil");
  });
  await etape('réimporter le même mois : demande avant de remplacer', async () => {
    await c.toucher('Autres fiches et sauvegarde');
    await c.choisir('Importer une autre fiche', fiche);
    await voir('Remplacer la fiche ?');
    await photo('24-remplacer-la-fiche');
    await c.toucher('Garder ma fiche actuelle');
    await jour(22); await voir('64 personnes');
    await c.toucher('Autres fiches et sauvegarde');
    await c.choisir('Importer une autre fiche', exporte);
    await c.toucher('Remplacer par la nouvelle');
    await voir('336 personnes');
    await jour(22);
    await voir('64 personnes À confirmer');
  });
  await etape('restaurer sur les données actuelles : demande, puis tout revient', async () => {
    await c.toucher('Autres fiches et sauvegarde');
    await c.choisir('Restaurer', sauvegarde);
    await voir('Restaurer cette sauvegarde ?');
    await lisible('restaurer');
    await photo('25-restaurer');
    await c.toucher('Oui, tout remplacer');
    await voir('Sauvegarde restaurée');
    await jour(22);
    await voir('64 personnes Confirmé');
  });
  await etape('rappel d\'export après plus de 3 jours', async () => {
    await c.js(`new Promise((ok) => { const r = indexedDB.open('repas-caritas'); r.onsuccess = () => { const t = r.result.transaction('fiches', 'readwrite'); const s = t.objectStore('fiches'); s.get('2026-12').onsuccess = (e) => { const f = e.target.result; f.dernierExport = new Date(Date.now() - 5 * 864e5).toISOString(); s.put(f); }; t.oncomplete = () => { r.result.close(); ok(); }; }; })`);
    await c.recharger();
    await voir('le dernier export date de 5 jours');
    await photo('26-rappel-export');
  });
  await etape('bouton retour du téléphone', async () => {
    await jour(22); await c.toucher('css:.case.soir');
    await c.js('history.back()');
    await c.jusqua("document.querySelector('.cases')");
  });
  assert.deepEqual(c.erreurs.filter((e) => !/sw\.js|ERR_CONNECTION/.test(e)), []);
  await c.tuer();

  await etape('restaurer sur un téléphone neuf : ordre, confirmations et raison', async () => {
    serveur = await demarrer();
    c = await ouvrirChrome(neuf, dl);
    await c.taille(360, 740);
    await c.aller(URL_APPLI);
    await c.choisir("J'ai une sauvegarde", sauvegarde);
    await voir('Restaurer cette sauvegarde ?');
    await c.recharger(); await voir('Importer ma fiche Excel');
    await c.choisir("J'ai une sauvegarde", sauvegarde);
    await c.toucher('css:.bouton.fort');
    await voir('Sauvegarde restaurée');
    await jour(22);
    await voir('64 personnes Confirmé');
    await c.toucher('css:.case.midi');
    const noms = await c.js("[...document.querySelectorAll('.personne .nom')].map((e) => e.textContent)");
    assert.deepEqual(noms.slice(0, 5), attendus.slice(1)); // le premier a été retiré après confirmation
  });
  await etape('grand écran d\'ordinateur', async () => {
    await c.S('Emulation.setDeviceMetricsOverride', { width: 1280, height: 760, deviceScaleFactor: 1, mobile: false });
    await c.js("location.hash = '#/pointage/2026-12-22/midi'");
    await c.recharger();
    await c.taper('ndekola');
    await lisible('ordinateur');
    await photo('27-ordinateur');
  });
  await etape('essai par Wi-Fi (adresse sans https) : tout marche, sauf le mode sans internet', async () => {
    await c.taille(360, 740);
    await c.aller(`http://telephone.test:${PORT}/`);
    assert.equal(await c.js('isSecureContext'), false);
    await c.choisir('Importer ma fiche', fiche);
    await voir('335 personnes');
    await c.toucher('css:.case.midi');
    await pointer(nomInvente(5));
    await c.recharger();
    assert.equal(await compteur(), 1);
  });
  assert.deepEqual(c.erreurs.filter((e) => !/ERR_CONNECTION/.test(e)), []);
  console.log(`\n${fini.length} parcours réussis. Captures : ${photos}`);
} finally {
  await c.tuer().catch(() => {});
  serveur.kill();
  if (process.env.GARDER) console.log(tmp); else { vider(); await pause(300); try { rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* sera nettoyé plus tard */ } }
}
