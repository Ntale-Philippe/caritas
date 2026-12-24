// Les essais tournent sur une fiche inventée et, si elle est là, sur la vraie fiche du
// dossier. Aucun vrai nom n'est écrit ici ni affiché : en cas d'erreur on ne montre que
// des positions et des nombres.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { lireFiche, ecrireFiche, creerMois, joursDuMois, REPAS, ErreurFiche, lettres } from '../appli/js/excel.js';
import { fabriquerFiche, JSZip } from './fiche-inventee.js';

const racine = new URL('../', import.meta.url);
const vraie = readdirSync(racine).find((n) => n.endsWith('.xlsx') && !n.startsWith('~$'));
const FICHES = [['fiche inventée', await fabriquerFiche()]];
if (vraie) FICHES.push(['vraie fiche', new Uint8Array(readFileSync(new URL(encodeURIComponent(vraie), racine)))]);

// --- lecteur indépendant du code testé
const colNum = (s) => [...s].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0);
async function brut(donnees) {
  const zip = await JSZip.loadAsync(donnees);
  const wb = await zip.file('xl/workbook.xml').async('string');
  const rid = /<sheet name="PPL"[^>]*r:id="([^"]+)"/.exec(wb)[1];
  const rels = await zip.file('xl/_rels/workbook.xml.rels').async('string');
  const rel = rels.match(/<Relationship\b[^>]*>/g).find((r) => r.includes(`Id="${rid}"`));
  const chemin = 'xl/' + /Target="([^"]+)"/.exec(rel)[1];
  const xml = await zip.file(chemin).async('string');
  const cellules = new Map();
  for (const m of xml.matchAll(/<c r="([A-Z]+)(\d+)"([^>]*?)(?:\/>|>(.*?)<\/c>)/gs)) {
    cellules.set(m[1] + m[2], { c: colNum(m[1]), l: +m[2], a: m[3], x: m[4] ?? '' });
  }
  const v = (ref) => +(/<v>([^<]*)<\/v>/.exec(cellules.get(ref)?.x ?? '')?.[1] ?? 0);
  return { zip, wb, rels, chemin, xml, cellules, v };
}
const empreinte = async (zip, n) => createHash('sha1').update(await zip.file(n).async('uint8array')).digest('hex');
const total = (f) => Object.values(f.repas).flatMap((j) => REPAS.map((r) => j[r].length)).reduce((a, b) => a + b, 0);
const vide = (f, n = 1) => f.personnes.filter((p) => !Object.values(f.repas).some((j) => REPAS.some((r) => j[r].includes(p.id)))).slice(0, n);

/** Recalcule chaque formule SUM / renvoi et compare avec la valeur enregistrée. */
function verifierTotaux(b, nbPersonnes) {
  let formules = 0;
  for (const [ref, k] of b.cellules) {
    const f = /<f([^>]*)>([^<]*)<\/f>|<f[^>]*\/>/.exec(k.x);
    if (!f) continue;
    formules++;
    assert.ok(f[2] && !f[1], `formule simple attendue en ${ref}`);
    const s = /^SUM\(([A-Z]+)(\d+):([A-Z]+)(\d+)\)$/.exec(f[2]);
    let n = 0;
    if (s) for (let c = colNum(s[1]); c <= colNum(s[3]); c++) for (let l = +s[2]; l <= +s[4]; l++) n += b.v(lettres(c) + l);
    else n = b.v(f[2]);
    assert.equal(b.v(ref), n, `valeur à jour en ${ref}`);
  }
  assert.ok(formules >= nbPersonnes);
}

for (const [nom, origine] of FICHES) {
  test(`${nom} : lecture`, async () => {
    const f = await lireFiche(origine, JSZip);
    assert.equal(f.mois, '2026-12');
    assert.equal(f.personnes.length, 335);
    assert.equal(Object.keys(f.repas).length, 31);
    assert.deepEqual(f.etranges, []);
    const b = await brut(origine);
    const uns = [...b.cellules.values()].filter((k) => k.c >= 8 && k.c <= 97 && k.l >= 8 && k.l < 416 && k.x === '<v>1</v>').length;
    assert.equal(total(f), uns);
    if (nom === 'vraie fiche') console.log(`   somme des 1 dans la vraie fiche : ${uns}`);
  });

  test(`${nom} : exporter sans pointer ne change que les totaux et ajoute le 31`, async () => {
    const f = await lireFiche(origine, JSZip);
    const sortie = await ecrireFiche(origine, f, JSZip);
    const a = await brut(origine);
    const b = await brut(sortie);

    // Tous les autres morceaux du fichier sont identiques, octet pour octet.
    const permis = new Set([a.chemin, 'xl/calcChain.xml', 'xl/_rels/workbook.xml.rels', '[Content_Types].xml', 'xl/workbook.xml', 'xl/drawings/drawing1.xml', 'xl/drawings/drawing2.xml']);
    const modifies = [];
    for (const n of Object.keys(a.zip.files)) {
      if (a.zip.files[n].dir) continue;
      if (n === 'xl/calcChain.xml') { assert.equal(b.zip.file(n), null); continue; }
      if (await empreinte(a.zip, n) !== await empreinte(b.zip, n)) { modifies.push(n); assert.ok(permis.has(n), `${n} a changé`); }
    }
    assert.deepEqual(Object.keys(b.zip.files).filter((n) => !a.zip.files[n]), []);
    assert.ok(!b.rels.includes('calcChain'));

    // Chaque cellule d'origine est inchangée, sauf les formules de totaux.
    for (const [ref, k] of a.cellules) {
      const nref = lettres(k.c >= 98 ? k.c + 3 : k.c) + k.l;
      const n = b.cellules.get(nref);
      assert.ok(n, `${ref} a disparu`);
      if (k.x.includes('<f')) { assert.equal(n.a, k.a, `style de ${ref}`); continue; }
      assert.ok(n.a === k.a && n.x === k.x, `${ref} a changé`);
    }
    // Le 31 : date suivante, mêmes titres et styles que le 30, fusion et largeurs.
    assert.equal(b.v('CT6'), 46387);
    for (const [n, o] of [['CT', 'CQ'], ['CU', 'CR'], ['CV', 'CS']]) {
      assert.equal(b.cellules.get(n + 7).x, a.cellules.get(o + 7).x);
      assert.equal(b.cellules.get(n + 7).a, a.cellules.get(o + 7).a);
      assert.equal(b.cellules.get(n + 6).a, a.cellules.get(o + 6).a);
    }
    for (const m of ['CT6:CV6', 'A1:CV3', 'A4:CV4']) assert.ok(b.xml.includes(`<mergeCell ref="${m}"/>`), m);
    const nb = (s) => s.match(/<mergeCell /g).length;
    assert.equal(nb(b.xml), nb(a.xml) + 1);
    const largeur = (x, c) => /width="([^"]+)"/.exec(x.match(/<col [^>]*>/g).find((d) => +/min="(\d+)"/.exec(d)[1] <= c && +/max="(\d+)"/.exec(d)[1] >= c) ?? '')?.[1];
    for (let c = 1; c <= 97; c++) assert.equal(largeur(b.xml, c), largeur(a.xml, c), `largeur ${lettres(c)}`);
    for (let k = 0; k < 3; k++) assert.equal(largeur(b.xml, 98 + k), largeur(a.xml, 95 + k));
    assert.equal(largeur(b.xml, 101), largeur(a.xml, 98));

    // Totaux : chaque personne a sa formule, tout est à jour, les deux totaux comptent tout le monde.
    verifierTotaux(b, 335);
    for (let l = 8; l <= 342; l++) assert.ok(b.cellules.get(`CW${l}`)?.x.startsWith(`<f>SUM(H${l}:CV${l})</f>`), `total ligne ${l}`);
    assert.equal(b.v('CW5'), total(f));
    assert.equal(b.v('CW416'), total(f));
    if (nom === 'vraie fiche') { assert.equal(b.v('CW5'), 3462); console.log(`   total après export : ${b.v('CW5')} ; morceaux modifiés : ${modifies.join(', ')}`); }

    const g = await lireFiche(sortie, JSZip);
    assert.ok(JSON.stringify(g) === JSON.stringify(f), 'mêmes personnes et mêmes repas après réimport');
  });

  test(`${nom} : pointer 3 personnes, ajouter 1 nom, le 31, retirer 1, puis réimporter`, async () => {
    const f = await lireFiche(origine, JSZip);
    const avant = total(f);
    const trois = [f.personnes[0], f.personnes[150], f.personnes[334]].map((p) => p.id);
    f.repas['2026-12-22'].midi = [...trois];
    f.repas['2026-12-31'].soir = [trois[2], trois[0]];
    const retire = f.repas['2026-12-10'].matin.pop();
    f.personnes.push({ id: 'N1', nom: 'ESSAI & <NOUVEAU> Élodie', sexe: 'F', age: '29', qualite: 'INFIRMIERE', tel: '0800 000 999' });
    f.repas['2026-12-22'].midi.push('N1');
    f.repas['2026-12-31'].matin.push('N1');
    const sortie = await ecrireFiche(origine, f, JSZip);
    const g = await lireFiche(sortie, JSZip);
    assert.equal(g.personnes.length, 336);
    const { id, ...n } = g.personnes.at(-1);
    assert.deepEqual(n, { ligne: 343, no: '336', nom: 'ESSAI & <NOUVEAU> Élodie', sexe: 'F', age: '29 ANS', qualite: 'INFIRMIERE', tel: '800000999' });
    assert.ok(JSON.stringify(g.repas['2026-12-22'].midi) === JSON.stringify([...trois, id]));
    assert.deepEqual(g.repas['2026-12-31'].matin, [id]);
    assert.deepEqual(g.repas['2026-12-31'].soir, [trois[0], trois[2]]);
    assert.ok(!g.repas['2026-12-10'].matin.includes(retire));
    assert.equal(total(g), avant + 4 + 3 - 1);
    const b = await brut(sortie);
    verifierTotaux(b, 336);
    assert.equal(b.v('CT416'), 1);
    assert.equal(b.v('CV5'), 2);
    assert.equal(b.v('CW343'), 2);
    assert.equal(b.v('CW416'), total(g));
  });

  test(`${nom} : plus de place, la ligne des totaux descend`, async () => {
    const f = await lireFiche(origine, JSZip);
    for (let i = 0; i < 80; i++) f.personnes.push({ id: `N${i}`, nom: `PERSONNE INVENTEE ${i}` });
    f.repas['2026-12-31'].midi = f.personnes.slice(-80).map((p) => p.id);
    const avant = total(f);
    const sortie = await ecrireFiche(origine, f, JSZip);
    const b = await brut(sortie);
    assert.equal(b.cellules.get('H423').x.replace(/<v>.*/, ''), '<f>SUM(H8:H422)</f>');
    assert.ok(b.cellules.get('H5').x.startsWith('<f>H423</f>'));
    verifierTotaux(b, 415);
    assert.equal(b.v('CU423'), 80);
    assert.equal(b.v('CW5'), avant);
    const g = await lireFiche(sortie, JSZip);
    assert.equal(g.personnes.length, 415);
    assert.equal(g.personnes.at(-1).no, '415');
    assert.equal(total(g), avant);
  });

  test(`${nom} : créer janvier, février et mars : mêmes personnes, aucun repas, bonnes dates`, async () => {
    const dec = await lireFiche(origine, JSZip);
    dec.personnes.push({ id: 'N1', nom: 'PERSONNE INVENTEE', sexe: 'F', age: '29', qualite: 'INFIRMIERE', tel: '0800000999' });
    const sans = (p) => p.map(({ id, ligne, no, age, tel, ...x }) => x);
    let fichier = origine;
    let gens = dec.personnes;
    for (const [mois, jours, premier] of [['2027-01', 31, 46388], ['2027-02', 28, 46419], ['2027-03', 31, 46447], ['2028-02', 29, 46784], ['2028-04', 30, 46844]]) {
      fichier = await creerMois(fichier, { personnes: gens, mois }, JSZip);
      const f = await lireFiche(fichier, JSZip);
      assert.equal(f.mois, mois);
      assert.equal(total(f), 0);
      assert.deepEqual(f.etranges, []);
      assert.equal(f.personnes.length, 336);
      assert.ok(JSON.stringify(sans(f.personnes)) === JSON.stringify(sans(dec.personnes)), 'mêmes personnes, même ordre');
      const b = await brut(fichier);
      const T = 7 + jours * 3 + 1;
      for (let j = 0; j < jours; j++) assert.equal(b.v(`${lettres(8 + j * 3)}6`), premier + j);
      assert.match(b.cellules.get(`${lettres(T)}8`).x, new RegExp(`SUM\\(H8:${lettres(T - 1)}8\\)`));
      assert.equal(Math.max(...[...b.cellules.values()].filter((k) => k.l === 7 && k.x).map((k) => k.c)), T, 'TOTAL juste après le dernier jour');
      verifierTotaux(b, 336);
      assert.ok(!b.xml.includes('#REF!') && !/NaN|undefined/.test(b.xml));
      const fusions = [...b.xml.matchAll(/<mergeCell ref="([A-Z]+)(\d+):([A-Z]+)(\d+)"/g)].map((m) => [colNum(m[1]), +m[2], colNum(m[3]), +m[4]]);
      assert.equal(fusions.filter(([c1, l1, c2]) => l1 === 6 && c1 >= 8 && c2 === c1 + 2 && c2 < T).length, jours, 'une date fusionnée par jour');
      assert.ok(fusions.every(([c1, , c2]) => c1 <= c2 && c2 <= T));
      const cols = b.xml.match(/<col [^>]*>/g).map((d) => [+/min="(\d+)"/.exec(d)[1], +/max="(\d+)"/.exec(d)[1]]);
      cols.forEach(([x, y], i) => assert.ok(x <= y && (!i || x > cols[i - 1][1]), 'largeurs dans l\'ordre'));

      // Le nouveau mois se pointe et se télécharge comme les autres.
      const g = structuredClone(f);
      const dernier = joursDuMois(mois).at(-1);
      g.repas[dernier].soir = [g.personnes[0].id, g.personnes[335].id];
      const sortie = await ecrireFiche(fichier, g, JSZip);
      const c = await brut(sortie);
      verifierTotaux(c, 336);
      assert.equal(c.v(`${lettres(T)}5`), 2);
      assert.match(c.cellules.get(`${lettres(T - 1)}343`).a, /s="/, 'la case pointée garde un cadre');
      assert.deepEqual((await lireFiche(sortie, JSZip)).repas[dernier].soir, g.repas[dernier].soir);
      gens = f.personnes;
    }
    // Décembre n'a pas bougé.
    assert.equal(total(await lireFiche(origine, JSZip)), total(dec));
  });
}

test('enlever des jours : images, noms définis, autres feuilles et zones suivent', async () => {
  const o = await modifier(await modifier(FICHES[0][1], (x) => x.replace('<c r="A1" ', '<c r="B1"><f>SUM(PPL!H8:CS8)</f><v>0</v></c><c r="C1"><f>PPL!CS9</f><v>0</v></c><c r="A1" '), 'xl/worksheets/sheet1.xml'),
    (x) => x.replace('<pageMargins', '<conditionalFormatting sqref="CQ8:CS20"><cfRule type="expression" priority="1"><formula>CQ8=1</formula></cfRule></conditionalFormatting><conditionalFormatting sqref="H8:CS20"><cfRule type="expression" priority="2"><formula>H8=1</formula></cfRule></conditionalFormatting><pageMargins'));
  const b = await brut(await creerMois(o, { personnes: (await lireFiche(o, JSZip)).personnes, mois: '2027-02' }, JSZip));
  assert.ok(b.wb.includes('PPL!$CN$416'), 'nom défini sur le total');
  const autre = await b.zip.file('xl/worksheets/sheet1.xml').async('string');
  assert.ok(autre.includes('<f>SUM(PPL!H8:CM8)</f>') && autre.includes('<f>#REF!</f>'));
  assert.deepEqual([...b.xml.matchAll(/<conditionalFormatting sqref="([^"]*)"/g)].map((m) => m[1]), ['H8:CM20']);
  const d = await b.zip.file('xl/drawings/drawing1.xml').async('string');
  assert.deepEqual([...d.matchAll(/<xdr:col>(\d+)</g)].map((m) => +m[1]), [1, 2, 91, 92]);
});

test('dates en texte ou répétées sur les 3 cases : toujours bien écrites', async () => {
  const lettre = (n) => lettres(n);
  const texte = await modifier(FICHES[0][1], (x) => x.replace(/<c r="([A-Z]+6)" s="6"><v>(\d+)<\/v><\/c>/g, (_, ref, n) => `<c r="${ref}" s="5" t="inlineStr"><is><t>${String(+n - 46356).padStart(2, '0')}/12/2026</t></is></c>`));
  const trois = await modifier(FICHES[0][1], (x) => x.replace(/<c r="([A-Z]+)6" s="6"><v>(\d+)<\/v><\/c><c r="([A-Z]+6)" s="6"\/><c r="([A-Z]+6)" s="6"\/>/g, '<c r="$16" s="6"><v>$2</v></c><c r="$3" s="6"><v>$2</v></c><c r="$4" s="6"><v>$2</v></c>'));
  for (const [quoi, o] of [['texte', texte], ['trois', trois]]) {
    let f = await lireFiche(o, JSZip);
    let fichier = o;
    for (const mois of ['2027-02', '2027-03']) {
      fichier = await creerMois(fichier, { personnes: f.personnes, mois }, JSZip);
      f = await lireFiche(fichier, JSZip);
      assert.equal(f.mois, mois);
      const b = await brut(fichier);
      for (let j = 0; j < joursDuMois(mois).length; j++) assert.equal(b.cellules.get(`${lettre(8 + j * 3)}6`).x.includes('<t'), quoi === 'texte');
    }
  }
});

test('enlever des jours : listes de choix et vue défilée restent justes', async () => {
  const o = await modifier(FICHES[0][1], (x) => x.replace('topLeftCell="G8"', 'topLeftCell="CP8"').replace('<pageMargins', '<dataValidations count="2"><dataValidation type="whole" sqref="CQ8:CS20"/><dataValidation type="whole" sqref="H8:J20"><formula1>1</formula1></dataValidation></dataValidations><pageMargins'));
  const { personnes } = await lireFiche(o, JSZip);
  const b = await brut(await creerMois(o, { personnes, mois: '2027-02' }, JSZip));
  assert.match(b.xml, /<dataValidations count="1"><dataValidation type="whole" sqref="H8:J20"><formula1>1<\/formula1><\/dataValidation><\/dataValidations>/);
  assert.match(b.xml, /topLeftCell="CN8"/);
});

test('un export réimporté puis réexporté est stable', async () => {
  const un = await ecrireFiche(FICHES[0][1], await lireFiche(FICHES[0][1], JSZip), JSZip);
  const deux = await ecrireFiche(un, await lireFiche(un, JSZip), JSZip);
  assert.ok((await brut(un)).xml === (await brut(deux)).xml);
});

test('images et noms définis suivent les colonnes ajoutées, les autres feuilles non', async () => {
  const b = await brut(await ecrireFiche(FICHES[0][1], await lireFiche(FICHES[0][1], JSZip), JSZip));
  assert.ok(b.wb.includes('PPL!$CW$416') && b.wb.includes('PPL!$C$1:$C$153'));
  const d = await b.zip.file('xl/drawings/drawing1.xml').async('string');
  assert.deepEqual([...d.matchAll(/<xdr:col>(\d+)</g)].map((m) => +m[1]), [1, 2, 100, 101]);
});

test('positions différentes après un nettoyage : moins de monde, total ailleurs', async () => {
  const o = await fabriquerFiche({ personnes: 60, ligneTotal: 90, sansTotalApres: 40 });
  const f = await lireFiche(o, JSZip);
  assert.equal(f.personnes.length, 60);
  const b = await brut(await ecrireFiche(o, f, JSZip));
  verifierTotaux(b, 60);
  assert.equal(b.v('CW90'), total(f));
});

test('mois de 28, 29, 30 et 31 jours', () => {
  assert.deepEqual(['2026-02', '2028-02', '2027-04', '2027-01'].map((m) => joursDuMois(m).length), [28, 29, 30, 31]);
});

test('mauvais fichier : message clair', async () => {
  await assert.rejects(lireFiche(new Uint8Array([1, 2, 3]), JSZip), ErreurFiche);
  const zip = await JSZip.loadAsync(FICHES[0][1]);
  zip.file('xl/workbook.xml', (await zip.file('xl/workbook.xml').async('string')).replace('name="PPL"', 'name="AUTRE"'));
  await assert.rejects(lireFiche(await zip.generateAsync({ type: 'uint8array' }), JSZip), /PPL/);
});

// --- fiches modifiées à la main ou par une autre appli
async function modifier(donnees, fn, chemin = 'xl/worksheets/sheet2.xml') {
  const zip = await JSZip.loadAsync(donnees);
  const avant = await zip.file(chemin).async('string');
  const apres = fn(avant);
  assert.notEqual(apres, avant, 'la modification doit avoir lieu');
  zip.file(chemin, apres);
  return zip.generateAsync({ type: 'uint8array' });
}
const base = FICHES[0][1];
const nouvelle = { id: 'N1', nom: 'PERSONNE INVENTEE' };
const cellule = (ref) => new RegExp(`<c r="${ref}"[^>]*?(?:/>|>.*?</c>)`);

test('références au bord de la feuille : jamais au-delà des limites', async () => {
  const o = await modifier(base, (x) => x.replace('activePane="bottomRight" state="frozen"/>', '$&<selection activeCell="A12" sqref="A12:XFD12 C1:C1048576"/>')
    .replace('</cols>', '<col min="99" max="16384" width="9"/></cols>'));
  const f = await lireFiche(o, JSZip);
  for (let i = 0; i < 80; i++) f.personnes.push({ ...nouvelle, id: `N${i}` });
  const b = await brut(await ecrireFiche(o, f, JSZip));
  assert.ok(b.xml.includes('sqref="A12:XFD12 C1:C1048576"') && b.xml.includes('<col min="102" max="16384"'));
});

test("nom effacé en bas : les repas restent, la nouvelle personne n'en hérite pas", async () => {
  const o = await modifier(base, (x) => x.replace(cellule('B342'), '').replace(cellule('CK342'), '').replace(/(<c r="A342".*?)(<\/row>)/, '$1<c r="CS342"><v>1</v></c>$2'));
  const f = await lireFiche(o, JSZip);
  assert.equal(f.personnes.length, 334);
  assert.ok(f.etranges.includes('CS342'));
  f.personnes.push(nouvelle);
  const s = await ecrireFiche(o, f, JSZip);
  const g = await lireFiche(s, JSZip);
  const p = g.personnes.at(-1);
  assert.deepEqual([p.ligne, p.nom, p.sexe, p.age, p.tel], [343, nouvelle.nom, '', '', '']);
  assert.ok(vide(g, 999).some((q) => q.id === p.id));
  verifierTotaux(await brut(s), 335);
});

test('ligne libre avec un reste et cachée : nettoyée et visible', async () => {
  const o = await modifier(base, (x) => x.replace('<row r="416"', '<row r="343" hidden="1"><c r="D343" t="inlineStr"><is><t>50 ANS</t></is></c></row>$&'));
  const f = await lireFiche(o, JSZip);
  f.personnes.push(nouvelle);
  const s = await ecrireFiche(o, f, JSZip);
  assert.equal((await lireFiche(s, JSZip)).personnes.at(-1).age, '');
  assert.ok(!(await brut(s)).xml.includes('hidden="1"'));
});

test('1 écrit comme texte, ou avec t="n" : compté dans les totaux', async () => {
  const f0 = await lireFiche(base, JSZip);
  let o = await modifier(base, (x) => x.replace(/(<c r="[A-Z]+\d+" s="[23]")(><v>1<\/v>)/g, '$1 t="n"$2'));
  let b = await brut(await ecrireFiche(o, await lireFiche(o, JSZip), JSZip));
  assert.equal(b.v('CW5'), total(f0));
  o = await modifier(base, (x) => x.replace(cellule('CS8'), '<c r="CS8" s="2" t="inlineStr"><is><t>1</t></is></c>'));
  b = await brut(await ecrireFiche(o, await lireFiche(o, JSZip), JSZip));
  assert.equal(b.v('CW5'), total(f0) + 1);
  verifierTotaux(b, 335);
});

test('numéros en formule partagée sur les lignes libres : pas de blocage', async () => {
  const o = await modifier(base, (x) => x.replace('<row r="416"', '<row r="343"><c r="A343"><f t="shared" ref="A343:A344" si="9">A342+1</f><v>336</v></c></row><row r="344"><c r="A344"><f t="shared" si="9"/><v>337</v></c></row>$&'));
  const f = await lireFiche(o, JSZip);
  f.personnes.push(nouvelle);
  const b = await brut(await ecrireFiche(o, f, JSZip));
  assert.equal(b.v('A343'), 336);
  assert.equal(b.cellules.get('A344').x, '<f>A343+1</f><v>337</v>');
});

test('« Déjeuner » est le repas de midi', async () => {
  const o = await modifier(base, (x) => x.replace('>Diner<', '>Déjeuner<'), 'xl/sharedStrings.xml');
  assert.ok(JSON.stringify(await lireFiche(o, JSZip)) === JSON.stringify(await lireFiche(base, JSZip)));
});

test('une autre feuille qui lit PPL est recalculée à l\'ouverture', async () => {
  const o = await modifier(base, (x) => x.replace('</row>', '<c r="B1"><f>PPL!CT416</f><v>999</v></c></row>'), 'xl/worksheets/sheet1.xml');
  const b = await brut(await ecrireFiche(o, await lireFiche(o, JSZip), JSZip));
  assert.ok((await b.zip.file('xl/worksheets/sheet1.xml').async('string')).includes('<f>PPL!CW416</f>'));
  assert.ok(b.wb.includes('</definedNames><calcPr fullCalcOnLoad="1"/>'));
});

test('fiche impossible à compléter : refusée dès la lecture, avec une explication', async () => {
  const refuser = async (fn, re) => assert.rejects(async () => lireFiche(await modifier(base, fn), JSZip), (e) => e instanceof ErreurFiche && re.test(e.message));
  // sous-totaux au milieu des noms
  await refuser((x) => x.replace(/<row r="100".*?<\/row>/, `<row r="100">${Array.from({ length: 90 }, (_, i) => `<c r="${lettres(8 + i)}100"><f>SUM(${lettres(8 + i)}8:${lettres(8 + i)}99)</f><v>1</v></c>`).join('')}</row>`), /ligne 100/);
  // premier jour effacé, colonne étrangère entre deux jours
  const sans = (cols) => (x) => cols.reduce((y, c) => y.replace(new RegExp(`<c r="${c}[67]"[^>]*?(?:/>|>.*?</c>)`, 'g'), ''), x);
  await refuser(sans(['H', 'I', 'J']), /manque le 01\/12\/2026/);
  await refuser((x) => sans(['N', 'O', 'P'])(x), /colonne P/);
});
