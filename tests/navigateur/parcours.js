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
      if (e.matches('button,summary,select,input:not([type=radio]),.choix label') && e.getBoundingClientRect().height < 47.5) r.push('trop bas: ' + (e.innerText || e.id)); } return [...new Set(r)]; })()`);
  assert.deepEqual(d, [], ou);
};
const choisirMois = (m) => c.js(`(() => { const e = document.querySelector('#mois'); e.value = '${m}'; if (e.value !== '${m}') throw new Error('mois absent'); })()`);
/** Dépose le fichier, pour le bon mois, et confirme. */
const deposer = async (f) => { await choisirMois('2026-12'); await c.choisir('Choisir le fichier Excel', f); await c.toucher('Oui, je confirme'); };
const visible = (sel) => c.js(`(() => { const z = document.querySelector('.resultats').getBoundingClientRect(); return [...document.querySelectorAll(${JSON.stringify(sel)})].filter((e) => { const r = e.getBoundingClientRect(); return r.top >= z.top - 1 && r.bottom <= Math.min(z.bottom, innerHeight) + 1; }).length; })()`);

try {
  await c.taille(360, 740);
  await etape('première ouverture : le mois, puis un seul bouton', async () => {
    await c.aller(URL_APPLI);
    await voir('Dépose ici le fichier Excel du mois de :');
    assert.equal(await c.js("document.querySelectorAll('.bouton').length"), 1);
    assert.equal(await c.js("document.querySelector('#mois').value"), new Date().toLocaleDateString('sv').slice(0, 7), 'le mois en cours est proposé');
    await voir('prête à marcher sans internet');
    await lisible('première ouverture');
    await photo('01-premiere-ouverture');
  });
  await etape('mauvais fichier : message simple', async () => {
    const f = join(tmp, 'faux.xlsx'); writeFileSync(f, 'bonjour');
    await c.choisir('Choisir le fichier Excel', f);
    await voir("n'est pas une fiche Excel");
  });
  await etape('mauvais mois : prévenu avant de travailler', async () => {
    await choisirMois('2026-10');
    await c.choisir('Choisir le fichier Excel', fiche);
    await voir("Tu as choisi le mois d'octobre 2026, mais ce fichier est celui du mois de décembre 2026.");
    await lisible('mauvais mois');
    await photo('03-mauvais-mois');
    await c.toucher('Choisir un autre fichier');
    assert.equal(await c.js("document.querySelector('#mois').value"), '2026-10');
  });
  await etape('déposer la fiche : confirmer le fichier et le mois', async () => {
    await choisirMois('2026-12');
    await c.choisir('Choisir le fichier Excel', fiche);
    await voir("Tu confirmes que c'est avec ce fichier que nous allons travailler pour le mois de décembre 2026 ?");
    await voir('fiche-inventee.xlsx'); await voir('335 personnes');
    await lisible('confirmer le fichier');
    await photo('02-confirmer-le-fichier');
    await c.toucher('Non, choisir un autre fichier');
    await voir('Dépose ici');
    await deposer(fiche);
    await voir('Fichier prêt : 335 personnes');
    await jour(23);
    await lisible('accueil');
    await photo('04-accueil');
    await jour(21);
    await voir('À confirmer');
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
    await photo('05-pointage-clavier-ouvert');
    await c.js("document.querySelector('#nom').value=''; document.querySelector('#nom').dispatchEvent(new Event('input'))");
    await pointer(nomInvente(3));
    assert.equal(await c.js('document.activeElement.id'), 'nom', 'le clavier reste ouvert');
    assert.equal(await c.js("document.querySelector('#nom').value"), '');
    await voir(`1. ${nomInvente(3)}, pointé`);
    await photo('06-pointage-message');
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
    await photo('07-recherche-telephone');
    await c.touche('Enter', 13);
    await c.jusqua("+document.querySelector('.compteur').textContent === 2");
    
  });
  await etape('nouveau nom : noms proches, puis ajout', async () => {
    await c.taper('TANDRICO BOSSANGO');
    await c.toucher('Ajouter ce nom');
    await voir("C'est peut-être");
    await lisible('nouveau nom');
    await photo('08-nouveau-nom-proches');
    await c.toucher('css:[data-action=retour]');
    await c.jusqua("document.querySelector('#nom').value === 'TANDRICO BOSSANGO'");
    await c.js("document.querySelector('#nom').value=''; document.querySelector('#nom').dispatchEvent(new Event('input'))");
    await c.taper('VUKANGI DELORME');
    await voir('Aucun nom ne correspond');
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
  const lesNoms = () => c.js("[...document.querySelectorAll('.personne .nom')].map((e) => e.textContent)");
  await etape('63 pointés, 64 sur le papier : vérifier la liste dans l\'ordre, ajouter, confirmer', async () => {
    const t = Date.now(); let n = 6;
    for (let i = 160; n < 63; i++, n++) { await pointer(nomInvente(i)); attendus.push(nomInvente(i)); }
    console.log(`   57 noms de suite en ${Math.round((Date.now() - t) / 1000)} s (dont l'attente contre le double appui)`);
    await c.toucher("J'ai terminé");
    await voir('63 personnes pointées');
    await voir('Est-ce le même nombre que sur ta liste papier ?');
    assert.equal(await c.js("document.querySelectorAll('input').length"), 0, 'aucun nombre ni raison à écrire');
    await lisible('fin');
    await photo('11-fin-de-liste');
    await c.toucher('Non, vérifier la liste');
    await voir("dans ton ordre");
    assert.deepEqual(await lesNoms(), attendus);
    assert.ok(await c.js("(() => { const e = document.querySelector('.bande > span'); return e.scrollHeight <= e.clientHeight + 1; })()"), 'consigne entière');
    await lisible('vérifier');
    await photo('12-verifier-la-liste');
    await c.toucher("Ajouter quelqu'un");
    await pointer(nomInvente(300)); attendus.push(nomInvente(300));
    await c.toucher("J'ai terminé");
    await voir('64 personnes pointées');
    await c.toucher('Oui, je confirme', { fois: 2 });
    await voir('Midi confirmé : 64 personnes');
    await voir('64 personnes Confirmé');
    await photo('13-accueil-confirme');
    assert.ok(await c.js('history.state.n === history.state.accueil'), 'retour ne ramène pas dans une étape finie');
  });
  await etape('retirer une personne d\'une liste confirmée : à confirmer de nouveau', async () => {
    await c.toucher('css:.case.midi');
    await voir('Liste confirmée');
    await photo('14-liste-confirmee');
    await c.toucher('css:.retirer'); attendus.shift();
    await voir('à confirmer de nouveau');
    await c.toucher('css:[data-action=retour]');
    await voir('63 personnes À confirmer');
  });
  await etape('une personne en trop : retirée pendant la vérification, puis « Je confirme », sans raison', async () => {
    await c.toucher('css:.case.midi');
    await pointer(nomInvente(301)); await pointer(nomInvente(302)); attendus.push(nomInvente(301));
    await c.toucher("J'ai terminé");
    await c.toucher('Non, vérifier la liste');
    await c.toucher('css:.personnes li:last-child .retirer');
    await voir('retiré');
    await c.toucher('Je confirme');
    await voir('Midi confirmé : 64 personnes');
    await c.recharger(); await jour(22);
    await voir('64 personnes Confirmé');
  });
  await etape('liste vide : impossible à confirmer', async () => {
    await c.toucher('css:.case.soir');
    await c.toucher("J'ai terminé");
    await voir('Tu ne peux pas confirmer une liste vide');
    assert.ok(!(await c.texte()).includes('je confirme'));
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
  await etape('télécharger sans internet : listes à confirmer, fichier juste, nom et dossier', async () => {
    await voir('Pas encore téléchargé');
    await c.toucher('Télécharger le fichier Excel');
    await voir('Listes à confirmer');
    await voir('Du 1er au 4 décembre : matin, midi, soir');
    await voir('Le 31 décembre : matin, soir');
    await voir('Télécharge le fichier Excel pour vérifier le pointage.');
    await lisible('télécharger');
    await photo('19-telecharger');
    await c.toucher('css:.bouton.fort');
    await voir('Fichier téléchargé.');
    await lisible('téléchargé');
    await photo('20-telecharge');
    exporte = await attendreFichier('Fiche de pointage');
    assert.ok((await c.texte()).includes(exporte.split(/[\\/]/).at(-1)), 'le nom affiché est celui du fichier');
    const f = await lireFiche(readFileSync(exporte), JSZip);
    assert.equal(f.personnes.length, 336);
    assert.equal(f.personnes.at(-1).nom, 'VUKANGI DELORME');
    assert.equal(f.repas['2026-12-22'].midi.length, 64);
    assert.equal(f.repas['2026-12-31'].soir.length, 2);
    assert.ok(!(await c.texte()).includes('WhatsApp'));
    await c.toucher("Retour à l'accueil");
    await voir('Dernier téléchargement :');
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
    await c.toucher("Mettre le fichier d'un autre mois"); await lisible('autre mois');
    await deposer(fiche);
    await voir('Remplacer la fiche ?');
    await photo('24-remplacer-la-fiche');
    await c.toucher('Garder ma fiche actuelle');
    await jour(22); await voir('64 personnes');
    await c.toucher('Autres fiches et sauvegarde');
    await c.toucher("Mettre le fichier d'un autre mois"); await deposer(exporte);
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
    await voir("la dernière fois, c'était il y a 5 jours");
    await photo('26-rappel');
  });
  await etape('bouton retour du téléphone', async () => {
    await jour(22); await c.toucher('css:.case.soir');
    await c.js('history.back()');
    await c.jusqua("document.querySelector('.cases')");
  });
  assert.deepEqual(c.erreurs.filter((e) => !/sw\.js|ERR_CONNECTION/.test(e)), []);
  await c.tuer();

  await etape('restaurer sur un téléphone neuf : ordre et confirmations', async () => {
    serveur = await demarrer();
    c = await ouvrirChrome(neuf, dl);
    await c.taille(360, 740);
    await c.aller(URL_APPLI);
    await c.choisir("J'ai une sauvegarde", sauvegarde);
    await voir('Restaurer cette sauvegarde ?');
    await c.recharger(); await voir('Dépose ici');
    await c.choisir("J'ai une sauvegarde", sauvegarde);
    await c.toucher('css:.bouton.fort');
    await voir('Sauvegarde restaurée');
    await jour(22);
    await voir('64 personnes Confirmé');
    await c.toucher('css:.case.midi');
    const noms = await c.js("[...document.querySelectorAll('.personne .nom')].map((e) => e.textContent)");
    assert.deepEqual(noms.slice(0, 64), attendus);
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
    await deposer(fiche);
    await voir('Fichier prêt');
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
