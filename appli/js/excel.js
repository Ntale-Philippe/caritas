// Lecture et écriture de la fiche Excel.
// On repart toujours du fichier d'origine et on ne change que le nécessaire dans
// le XML de la feuille PPL : logos, couleurs, fusions et autres feuilles restent intacts.

export const REPAS = ['matin', 'midi', 'soir'];

/** Erreur dont le message peut être montré tel quel à l'utilisateur. */
export class ErreurFiche extends Error {}

// ---------------------------------------------------------------- petits outils

const nettoyer = (s) =>
  String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

const lireXml = (s) =>
  s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(lt|gt|amp|quot|apos));/gi, (_, h, d, n) =>
    h ? String.fromCodePoint(parseInt(h, 16)) : d ? String.fromCodePoint(+d)
      : { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" }[n.toLowerCase()]);

const ecrireXml = (s) =>
  String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const attribut = (attrs, nom) => {
  const m = new RegExp(`(?:^|\\s)${nom}="([^"]*)"`).exec(attrs);
  return m ? m[1] : null;
};

export function lettres(n) {
  let s = '';
  for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}
const numero = (l) => [...l].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0);

const EPOQUE = Date.UTC(1899, 11, 30);
const serieVersIso = (n) => new Date(EPOQUE + Math.floor(n) * 864e5).toISOString().slice(0, 10);
const isoVersSerie = (iso) => Math.round((Date.parse(iso + 'T00:00:00Z') - EPOQUE) / 864e5);

/** Tous les jours d'un mois « 2026-12 ». */
export function joursDuMois(mois) {
  const [a, m] = mois.split('-').map(Number);
  const n = new Date(Date.UTC(a, m, 0)).getUTCDate();
  return Array.from({ length: n }, (_, i) => `${mois}-${String(i + 1).padStart(2, '0')}`);
}

// ---------------------------------------------------------------- formules

// Repère les références dans une formule, sans se tromper avec les textes entre
// guillemets, les noms de fonctions (LOG10) ou les nombres.
const JETONS = new RegExp(
  '"(?:[^"]|"")*"'
  + "|((?:'(?:[^']|'')+'|[A-Za-z_\\u00c0-\\uffff][\\w.\\u00c0-\\uffff]*)!)?"
  + '(\\$?[A-Z]{1,3}\\$?\\d+(?::\\$?[A-Z]{1,3}\\$?\\d+)?|\\$?[A-Z]{1,3}:\\$?[A-Z]{1,3}|\\$?\\d+:\\$?\\d+)(?![\\w(.])'
  + '|[A-Za-z_\\u00c0-\\uffff][\\w.\\u00c0-\\uffff]*|\\d[\\w.]*', 'g');

/** Applique `fn(col, ligne, colFixe, ligneFixe, bout)` à chaque bout de référence (bout : '', 'debut' ou 'fin'). */
function changerRefs(formule, fn, garderFeuille = () => true) {
  return formule.replace(JETONS, (tout, feuille, ref) => {
    if (!ref || !garderFeuille(feuille)) return tout;
    const bouts = ref.split(':');
    let perdue = false;
    const suite = bouts.map((bout, i) => {
      const [, cf, c, lf, l] = /^(\$?)([A-Z]*)(\$?)(\d*)$/.exec(bout);
      const fixeLigne = c ? lf : cf || lf;
      const [nc, nl] = fn(c ? numero(c) : null, l ? +l : null, !!(c && cf), !!fixeLigne, bouts.length < 2 ? '' : i ? 'fin' : 'debut');
      if (nc === ENLEVEE) perdue = true;
      return (c ? cf + lettres(nc) : '') + (l ? (c ? lf : cf || lf) + nl : '');
    });
    if (!perdue && suite.length > 1) {
      const [d, f] = suite.map((x) => /^\$?([A-Z]*)/.exec(x)[1]).map((x) => (x ? numero(x) : 0));
      const [d0, f0] = bouts.map((x) => /^\$?([A-Z]*)/.exec(x)[1]).map((x) => (x ? numero(x) : 0));
      perdue = d > f && d0 <= f0; // toute la plage a été enlevée
    }
    return perdue ? '#REF!' : (feuille ?? '') + suite.join(':');
  });
}

const ENLEVEE = -1;
const COL_MAX = 16384;
const LIGNE_MAX = 1048576;
const decaler = (op) => (op.n < 0 ? (c, l, _, __, bout) => {
  if (c === null || c < op.a) return [c, l];
  if (c >= op.a - op.n) return [c + op.n, l];
  return [bout === 'debut' ? op.a : bout === 'fin' ? op.a - 1 : ENLEVEE, l];
} : (c, l) => [
  c !== null && op.sens === 'col' && c >= op.a ? Math.min(c + op.n, COL_MAX) : c,
  l !== null && op.sens === 'ligne' && l >= op.a ? Math.min(l + op.n, LIGNE_MAX) : l,
]);

// ---------------------------------------------------------------- la feuille

const F_RE = /<f\b([^>]*?)(?:\/>|>([\s\S]*?)<\/f>)/;

class Feuille {
  constructor(xml, textes) {
    const debut = /<sheetData\s*>/.exec(xml);
    const fin = xml.indexOf('</sheetData>');
    if (!debut || fin < 0) throw new ErreurFiche('La feuille PPL est vide.');
    this.avant = xml.slice(0, debut.index + debut[0].length);
    this.apres = xml.slice(fin);
    this.textes = textes;
    this.operations = [];
    this.lignes = new Map();
    let n = 0;
    for (const m of xml.slice(this.avant.length, fin).matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
      n = +(attribut(m[1], 'r') ?? n + 1);
      const cellules = new Map();
      let c = 0;
      for (const k of (m[2] ?? '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const ref = attribut(k[1], 'r');
        c = ref ? numero(ref.replace(/\d+/, '')) : c + 1;
        cellules.set(c, { a: k[1].replace(/\s+r="[^"]*"/, ''), x: k[2] ?? null });
      }
      this.lignes.set(n, { a: m[1].replace(/\s+r="[^"]*"/, ''), cellules });
    }
  }

  xml() {
    const croissant = (a, b) => a[0] - b[0];
    let s = '';
    for (const [n, l] of [...this.lignes].sort(croissant)) {
      s += `<row r="${n}"${l.a}`;
      if (!l.cellules.size) { s += '/>'; continue; }
      s += '>';
      for (const [c, k] of [...l.cellules].sort(croissant)) {
        s += `<c r="${lettres(c)}${n}"${k.a}` + (k.x === null ? '/>' : `>${k.x}</c>`);
      }
      s += '</row>';
    }
    return this.avant + s + this.apres;
  }

  cellule(l, c) { return this.lignes.get(l)?.cellules.get(c); }

  valeur(l, c) {
    const k = this.cellule(l, c);
    if (!k || k.x === null) return '';
    const type = attribut(k.a, 't');
    if (type === 'inlineStr') {
      return [...k.x.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)]
        .map((m) => lireXml(m[1])).join('');
    }
    const v = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(k.x);
    if (!v) return '';
    return type === 's' ? this.textes[+v[1]] ?? '' : lireXml(v[1]);
  }

  nombre(l, c) {
    const v = this.valeur(l, c).trim();
    return v === '' ? NaN : Number(v);
  }

  aFormule(l, c) { return !!this.cellule(l, c)?.x && F_RE.test(this.cellule(l, c).x); }

  style(l, c) { const k = this.cellule(l, c); return k ? attribut(k.a, 's') : null; }

  /** Écrit une cellule en gardant son style, ou avec `style` si elle n'existe pas. */
  poser(l, c, contenu, { style = null, type = null } = {}) {
    let ligne = this.lignes.get(l);
    if (!ligne) this.lignes.set(l, ligne = { a: '', cellules: new Map() });
    const s = ligne.cellules.has(c) ? this.style(l, c) : style;
    ligne.cellules.set(c, { a: (s === null ? '' : ` s="${s}"`) + (type ? ` t="${type}"` : ''), x: contenu });
  }

  poserTexte(l, c, texte, style) {
    if (texte === '') return;
    this.poser(l, c, `<is><t xml:space="preserve">${ecrireXml(texte)}</t></is>`, { style, type: 'inlineStr' });
  }

  poserFormule(l, c, formule, valeur, style) {
    this.poser(l, c, `<f>${ecrireXml(formule)}</f><v>${valeur}</v>`, { style });
  }

  /** Remplace les formules partagées par des formules ordinaires équivalentes. */
  detacherFormules() {
    const modeles = new Map();
    const partagees = [];
    for (const [l, ligne] of this.lignes) for (const [c, k] of ligne.cellules) {
      const f = k.x && F_RE.exec(k.x);
      if (!f || attribut(f[1], 't') !== 'shared') continue;
      const si = attribut(f[1], 'si');
      if (f[2]) modeles.set(si, { l, c, f: f[2] });
      partagees.push({ l, c, k, si, propre: f[2] });
    }
    for (const { l, c, k, si, propre } of partagees) {
      const m = modeles.get(si);
      if (!m) continue;
      const texte = propre || changerRefs(m.f, (cc, ll, cFixe, lFixe) =>
        [cc === null || cFixe ? cc : cc + c - m.c, ll === null || lFixe ? ll : ll + l - m.l]);
      k.x = k.x.replace(F_RE, () => `<f>${texte}</f>`);
    }
  }

  /** Insère `n` colonnes ou lignes vides à la position `a`, comme le ferait Excel. */
  inserer(sens, a, n) {
    this.detacherFormules();
    const decalerMap = (map) => new Map([...map].map(([k, v]) => [k >= a ? k + n : k, v]));
    if (sens === 'ligne') this.lignes = decalerMap(this.lignes);
    for (const ligne of this.lignes.values()) {
      if (sens === 'col') {
        ligne.cellules = decalerMap(ligne.cellules);
        ligne.a = ligne.a.replace(/spans="(\d+):(\d+)"/, (_, x, y) => `spans="${x}:${+y >= a - 1 ? +y + n : y}"`);
      }
    }
    this.suivre({ sens, a, n });
  }

  /** Enlève `n` colonnes à partir de `a`, comme le ferait Excel. Les fusions sont à refaire après. */
  retirerColonnes(a, n) {
    this.detacherFormules();
    for (const ligne of this.lignes.values()) {
      ligne.cellules = new Map([...ligne.cellules].filter(([c]) => c < a || c >= a + n).map(([c, k]) => [c >= a ? c - n : c, k]));
      ligne.a = ligne.a.replace(/\s+spans="[^"]*"/, '');
    }
    this.avant = this.avant.replace(/<cols>([\s\S]*?)<\/cols>/, (_, dedans) => {
      const defs = [...dedans.matchAll(/<col\b([^>]*?)\/>/g)].map((m) => {
        const [min, max] = ['min', 'max'].map((x) => +attribut(m[1], x));
        return { min: min < a ? min : Math.max(min, a + n) - n, max: max < a ? max : Math.max(max, a + n - 1) - n, reste: m[1].replace(/\s+(min|max)="\d+"/g, '') };
      }).filter((d) => d.min <= d.max);
      return defs.length ? `<cols>${defs.map((d) => `<col min="${d.min}" max="${d.max}"${d.reste}/>`).join('')}</cols>` : '';
    });
    this.suivre({ sens: 'col', a, n: -n });
  }

  /** Répercute un ajout ou un retrait sur toutes les références de la feuille. */
  suivre(op) {
    const bouger = decaler(op);
    this.operations.push(op);
    for (const ligne of this.lignes.values()) {
      for (const k of ligne.cellules.values()) {
        if (k.x && k.x.includes('<f')) {
          k.x = k.x.replace(F_RE, (_, at, f) => {
            if (f === undefined) return _;
            const atts = at.replace(/\bref="([^"]*)"/, (__, v) => `ref="${changerRefs(v, bouger)}"`);
            return `<f${atts}>${changerRefs(f, bouger, (q) => !q)}</f>`;
          });
        }
      }
    }
    const zone = (v) => changerRefs(v, bouger).replace(/#REF!/g, '').replace(/\s+/g, ' ').trim();
    const zones = (s) => s
      .replace(/<(conditionalFormatting|dataValidation)\b([^>]*?)(?:\/>|>[\s\S]*?<\/\1>)/g, (tout, _, at) => (zone(attribut(at, 'sqref') ?? 'A1') ? tout : ''))
      .replace(/<dataValidations\b([^>]*)>([\s\S]*?)<\/dataValidations>/g, (_, at, dedans) => {
        const n = (dedans.match(/<dataValidation\b/g) ?? []).length;
        return n ? `<dataValidations${at.replace(/\bcount="\d+"/, `count="${n}"`)}>${dedans}</dataValidations>` : '';
      })
      .replace(/\b(ref|sqref|activeCell|topLeftCell)="([^"]*)"/g, (_, nom, v) => `${nom}="${zone(v) || lettres(op.a) + (/\d+/.exec(v)?.[0] ?? 1)}"`)
      .replace(/(<xm:sqref>)([^<]*)/g, (_, b, v) => b + (zone(v) || `${lettres(op.a)}1`))
      .replace(/<(formula[12]?)>([\s\S]*?)<\/\1>/g, (_, b, f) => `<${b}>${changerRefs(f, bouger, (q) => !q)}</${b}>`);
    this.avant = zones(this.avant);
    this.apres = zones(this.apres);
  }

  fusions() {
    return [...this.apres.matchAll(/<mergeCell ref="([A-Z]+)(\d+):([A-Z]+)(\d+)"\/>/g)]
      .map((m) => ({ c1: numero(m[1]), l1: +m[2], c2: numero(m[3]), l2: +m[4] }));
  }

  ecrireFusions(liste) {
    const xml = `<mergeCells count="${liste.length}">`
      + liste.map((f) => `<mergeCell ref="${lettres(f.c1)}${f.l1}:${lettres(f.c2)}${f.l2}"/>`).join('') + '</mergeCells>';
    this.apres = this.apres.replace(/<mergeCells\b[\s\S]*?<\/mergeCells>/, () => xml);
  }

  /** Ajoute 3 colonnes de largeurs identiques aux 3 colonnes qui précèdent `a`. */
  largeursApresInsertion(a) {
    this.avant = this.avant.replace(/<cols>([\s\S]*?)<\/cols>/, (_, dedans) => {
      const defs = [];
      for (const m of dedans.matchAll(/<col\b([^>]*?)\/>/g)) {
        const min = +attribut(m[1], 'min');
        const max = +attribut(m[1], 'max');
        const reste = m[1].replace(/\s+(min|max)="\d+"/g, '');
        if (min < a) defs.push({ min, max: Math.min(max, a - 1), reste });
        if (max >= a && Math.max(min, a) + 3 <= COL_MAX) defs.push({ min: Math.max(min, a) + 3, max: Math.min(max + 3, COL_MAX), reste });
      }
      for (let c = a - 3; c < a; c++) {
        const d = defs.find((x) => x.min <= c && c <= x.max);
        if (d) defs.push({ min: c + 3, max: c + 3, reste: d.reste });
      }
      defs.sort((x, y) => x.min - y.min);
      return `<cols>${defs.map((d) => `<col min="${d.min}" max="${d.max}"${d.reste}/>`).join('')}</cols>`;
    });
  }
}

// ---------------------------------------------------------------- repérage

function repasDuTitre(texte) {
  const t = nettoyer(texte);
  if (/^(p(t|etit)?de?j|matin)/.test(t)) return 'matin';
  if (/^(din|midi|dejeuner)/.test(t)) return 'midi';
  if (/^(soup|soir)/.test(t)) return 'soir';
  return null;
}

/** Trouve lignes et colonnes utiles en lisant la feuille, sans position écrite en dur. */
function reperer(f, decalageDates) {
  const numeros = [...f.lignes.keys()].sort((a, b) => a - b);
  const date = (l, c) => {
    const n = f.nombre(l, c);
    if (n > 40000 && n < 70000) return serieVersIso(n + decalageDates);
    const m = /^\s*(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\s*$/.exec(f.valeur(l, c));
    return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : null;
  };

  // Ligne des repas : celle qui contient le plus de titres matin / midi / soir.
  let ligneRepas = 0;
  let max = 0;
  for (const l of numeros.slice(0, 40)) {
    let n = 0;
    for (const c of f.lignes.get(l).cellules.keys()) if (repasDuTitre(f.valeur(l, c))) n++;
    if (n > max) { max = n; ligneRepas = l; }
  }
  if (max < 3) throw new ErreurFiche('Je ne trouve pas les repas (P.Dj, Diner, Souper) dans la feuille PPL.');

  const colonnesRepas = [...f.lignes.get(ligneRepas).cellules.keys()].sort((a, b) => a - b)
    .map((c) => ({ c, repas: repasDuTitre(f.valeur(ligneRepas, c)) })).filter((x) => x.repas);

  // Ligne des dates : juste au-dessus, celle qui contient le plus de dates.
  let ligneDates = 0;
  max = 0;
  for (const l of numeros.filter((x) => x < ligneRepas)) {
    const n = [...f.lignes.get(l).cellules.keys()].filter((c) => date(l, c)).length;
    if (n >= max && n > 0) { max = n; ligneDates = l; }
  }
  if (!ligneDates) throw new ErreurFiche('Je ne trouve pas les dates dans la feuille PPL.');

  const jours = new Map();
  for (const { c, repas } of colonnesRepas) {
    let iso = null;
    for (let k = c; k > c - 3 && !iso; k--) iso = date(ligneDates, k);
    if (!iso) throw new ErreurFiche(`Il manque une date au-dessus de la colonne ${lettres(c)}.`);
    if (!jours.has(iso)) jours.set(iso, {});
    if (jours.get(iso)[repas]) throw new ErreurFiche(`La date du ${iso.split('-').reverse().join('/')} est écrite deux fois dans la fiche.`);
    jours.get(iso)[repas] = c;
  }
  const compteMois = {};
  for (const [iso, cols] of jours) {
    if (REPAS.some((r) => !cols[r])) throw new ErreurFiche(`Le ${iso.split('-').reverse().join('/')} n'a pas ses 3 repas dans la fiche.`);
    compteMois[iso.slice(0, 7)] = (compteMois[iso.slice(0, 7)] ?? 0) + 1;
  }
  const mois = Object.keys(compteMois).sort((a, b) => compteMois[b] - compteMois[a])[0];
  if (Object.keys(compteMois).length > 1) throw new ErreurFiche('La fiche contient des dates de plusieurs mois. Il faut une fiche par mois.');

  const premierRepas = colonnesRepas[0].c;
  const dernierRepas = colonnesRepas.at(-1).c;

  if (dernierRepas - premierRepas + 1 !== colonnesRepas.length) {
    const c = colonnesRepas.find((x, i) => x.c !== premierRepas + i).c - 1;
    throw new ErreurFiche(`La colonne ${lettres(c)} est au milieu des repas mais n'est pas un repas. Enlève-la de la fiche, puis importe-la de nouveau.`);
  }

  // On sait ajouter les jours qui manquent à la fin, pas ceux du début ou du milieu.
  const dernierJour = [...jours.keys()].sort().at(-1);
  const absent = joursDuMois(mois).find((iso) => iso < dernierJour && !jours.has(iso));
  if (absent) throw new ErreurFiche(`Il manque le ${absent.split('-').reverse().join('/')} dans la fiche.`);

  // Colonnes des personnes, d'après les titres.
  const titres = new Map();
  for (const l of [ligneDates, ligneRepas]) {
    for (const c of f.lignes.get(l).cellules.keys()) {
      const t = nettoyer(f.valeur(l, c));
      if (t && !titres.has(c)) titres.set(c, t);
    }
  }
  const chercher = (re, ok) => [...titres].find(([c, t]) => ok(c) && re.test(t))?.[0] ?? null;
  const gauche = (c) => c < premierRepas;
  const col = {
    no: chercher(/^(n|no|num|numero)$/, gauche),
    nom: chercher(/^nom/, gauche),
    sexe: chercher(/^sexe/, gauche),
    age: chercher(/^age/, gauche),
    tel: chercher(/^(idpatient|tel|numtel|numerotel|phone|contact)/, gauche),
    qualite: chercher(/^(statut|qualite|fonction)/, gauche),
    total: chercher(/^total/, (c) => c > dernierRepas),
  };
  if (!col.nom) throw new ErreurFiche('Je ne trouve pas la colonne des noms dans la feuille PPL.');
  if (!col.total) throw new ErreurFiche('Je ne trouve pas la colonne TOTAL dans la feuille PPL.');

  // Lignes des totaux : celles où presque tous les repas ont une formule.
  const estTotal = (l) => colonnesRepas.filter(({ c }) => f.aFormule(l, c)).length > colonnesRepas.length / 2;
  const totaux = numeros.filter((l) => l > ligneRepas && estTotal(l));
  const ligneTotal = totaux.at(-1);
  if (!ligneTotal) throw new ErreurFiche('Je ne trouve pas la ligne des totaux en bas de la feuille PPL.');
  if (totaux.length > 1) {
    throw new ErreurFiche(`La ligne ${totaux[0]} contient des totaux au milieu des noms. Enlève-la de la fiche, puis importe-la de nouveau.`);
  }
  const ligneTotalHaut = numeros.find((l) => l < ligneDates && estTotal(l)) ?? null;

  const premiere = ligneRepas + 1;
  let derniere = ligneRepas; // dernière ligne avec un nom
  let occupee = ligneRepas; // dernière ligne avec un nom ou un repas : on n'écrit jamais par-dessus
  for (const l of numeros) {
    if (l < premiere || l >= ligneTotal) continue;
    if (f.valeur(l, col.nom).trim()) derniere = occupee = l;
    else if (colonnesRepas.some(({ c }) => f.valeur(l, c).trim())) occupee = l;
  }
  if (derniere < premiere) throw new ErreurFiche('Je ne trouve aucun nom dans la feuille PPL.');

  return { mois, jours, ligneDates, ligneRepas, ligneTotal, ligneTotalHaut, premiere, derniere, occupee, premierRepas, dernierRepas, col };
}

// ---------------------------------------------------------------- le classeur

/** Remplace un morceau du fichier sans ajouter de dossiers vides dans l'archive. */
const remplacer = (zip, chemin, contenu) => zip.file(chemin, contenu, { createFolders: false });

async function ouvrir(donnees, JSZip) {
  let zip;
  try { zip = await JSZip.loadAsync(donnees, { checkCRC32: true }); } catch {
    throw new ErreurFiche("Ce fichier n'est pas une fiche Excel (.xlsx) lisible.");
  }
  const lire = (chemin) => zip.file(chemin)?.async('string');
  const classeur = await lire('xl/workbook.xml');
  const liens = await lire('xl/_rels/workbook.xml.rels');
  if (!classeur || !liens) throw new ErreurFiche("Ce fichier n'est pas une fiche Excel (.xlsx) lisible.");

  const cible = {};
  for (const m of liens.matchAll(/<Relationship\b([^>]*?)\/?>/g)) {
    const t = attribut(m[1], 'Target');
    cible[attribut(m[1], 'Id')] = t.startsWith('/') ? t.slice(1) : 'xl/' + t;
  }
  const feuilles = [...classeur.matchAll(/<sheet\b([^>]*?)\/?>/g)].map((m) => ({
    nom: lireXml(attribut(m[1], 'name')), chemin: cible[attribut(m[1], 'r:id')],
  }));
  const ppl = feuilles.find((s) => nettoyer(s.nom) === 'ppl');
  if (!ppl) throw new ErreurFiche("Ce fichier n'a pas de feuille « PPL ». Choisis la bonne fiche.");

  const textesXml = await lire('xl/sharedStrings.xml') ?? '';
  const textes = [...textesXml.matchAll(/<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g)].map((m) =>
    [...(m[1] ?? '').replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t\b[^>]*?(?:\/>|>([\s\S]*?)<\/t>)/g)]
      .map((t) => lireXml(t[1] ?? '')).join(''));

  const f = new Feuille(await lire(ppl.chemin), textes);
  const decalageDates = /<workbookPr\b[^>]*date1904="(1|true)"/.test(classeur) ? 1462 : 0;
  return { zip, lire, classeur, liens, feuilles, ppl, f, decalageDates, plan: reperer(f, decalageDates) };
}

/** Pointages lus dans la feuille : Map « date|repas » -> Set de numéros de ligne. */
function lirePointages(f, plan) {
  const pointages = new Map();
  const etranges = [];
  for (const [iso, cols] of plan.jours) for (const r of REPAS) {
    const lignes = new Set();
    for (let l = plan.premiere; l < plan.ligneTotal; l++) {
      const v = f.valeur(l, cols[r]).trim();
      if (v === '' || Number(v) === 0) continue;
      if (Number(v) === 1 && f.valeur(l, plan.col.nom).trim()) lignes.add(l);
      else etranges.push(lettres(cols[r]) + l);
    }
    pointages.set(`${iso}|${r}`, lignes);
  }
  return { pointages, etranges };
}

/**
 * Lit la fiche.
 * @returns {{mois, personnes: [{id, ligne, no, nom, sexe, age, qualite, tel}],
 *   repas: {[date]: {matin: id[], midi: id[], soir: id[]}}, etranges: string[]}}
 */
export async function lireFiche(donnees, JSZip) {
  const { f, plan } = await ouvrir(donnees, JSZip);
  const texte = (l, c) => (c ? f.valeur(l, c).replace(/\s+/g, ' ').trim() : '');
  const personnes = [];
  for (let l = plan.premiere; l <= plan.derniere; l++) {
    const nom = texte(l, plan.col.nom);
    if (!nom) continue;
    personnes.push({
      id: `L${l}`, ligne: l, no: texte(l, plan.col.no), nom, sexe: texte(l, plan.col.sexe),
      age: texte(l, plan.col.age), qualite: texte(l, plan.col.qualite), tel: texte(l, plan.col.tel),
    });
  }
  const { pointages, etranges } = lirePointages(f, plan);
  const repas = {};
  for (const iso of joursDuMois(plan.mois)) {
    repas[iso] = Object.fromEntries(REPAS.map((r) => [r, [...(pointages.get(`${iso}|${r}`) ?? [])].map((l) => `L${l}`)]));
  }
  return { mois: plan.mois, personnes, repas, etranges };
}

// ---------------------------------------------------------------- l'export

/** Une date écrite comme du texte dans `modele` reste du texte, sinon Excel montrerait un nombre. */
function poserDate(f, plan, c, iso, decalageDates, modele = c) {
  const l = plan.ligneDates;
  if (f.valeur(l, modele).trim() && Number.isNaN(f.nombre(l, modele))) f.poserTexte(l, c, iso.split('-').reverse().join('/'));
  else f.poser(l, c, `<v>${isoVersSerie(iso) - decalageDates}</v>`);
}

function ajouterJour(f, plan, iso, decalageDates) {
  const modele = plan.dernierRepas - 2;
  const a = plan.dernierRepas + 1;
  const fusions = f.fusions();
  f.inserer('col', a, 3);
  f.largeursApresInsertion(a);
  for (const [l, ligne] of f.lignes) for (let k = 0; k < 3; k++) {
    const m = ligne.cellules.get(modele + k);
    if (!m) continue;
    if (l === plan.ligneRepas) ligne.cellules.set(a + k, { ...m });
    else f.poser(l, a + k, null, { style: f.style(l, modele + k) });
  }
  poserDate(f, plan, a, iso, decalageDates, modele);
  // Le titre s'étend jusqu'au nouveau jour, et la nouvelle date est fusionnée comme les autres.
  const suite = fusions.map((x) => ({ ...x }));
  for (const x of suite) {
    if (x.c1 >= a) { x.c1 += 3; x.c2 += 3; } else if (x.c2 >= a || (x.c2 === a - 1 && x.c1 < modele)) x.c2 += 3;
  }
  const dateModele = fusions.find((x) => x.l1 === plan.ligneDates && x.c1 === modele);
  if (dateModele) suite.push({ ...dateModele, c1: a, c2: a + 2 });
  f.ecrireFusions(suite);

  const veille = [...plan.jours.values()].find((j) => REPAS.some((r) => j[r] === modele));
  plan.jours.set(iso, Object.fromEntries(REPAS.map((r) => [r, veille[r] + 3])));
  plan.dernierRepas += 3;
  plan.col.total += 3;
}

/** Enlève les `n` derniers jours. */
function enleverJours(f, plan, n) {
  const k = n * 3;
  const a = plan.dernierRepas - k + 1;
  const suite = [];
  for (const x of f.fusions()) {
    const c1 = x.c1 < a ? x.c1 : Math.max(x.c1, a + k) - k;
    const c2 = x.c2 < a ? x.c2 : Math.max(x.c2, a + k - 1) - k;
    if (c1 <= c2 && (c1 < c2 || x.l1 < x.l2)) suite.push({ ...x, c1, c2 });
  }
  f.retirerColonnes(a, k);
  f.ecrireFusions(suite);
  plan.dernierRepas -= k;
  plan.col.total -= k;
}

/** « 0812345678 » ou « +243 812 345 678 » -> 812345678, comme dans la fiche. */
function telephonePourFiche(tel) {
  const chiffres = String(tel).replace(/[\s().-]/g, '').replace(/^(\+|00)?243(?=\d{9}$)/, '').replace(/^0(?=\d{9}$)/, '');
  return /^\d{6,15}$/.test(chiffres) && !chiffres.startsWith('0') ? { nombre: chiffres } : { texte: String(tel).trim() };
}

const agePourFiche = (age) => (/^\d+$/.test(String(age ?? '').trim()) ? `${String(age).trim()} ANS` : String(age ?? '').trim());

/** Ajoute les nouvelles personnes après la dernière. Rend la ligne de chacune. */
function ajouterPersonnes(f, plan, nouvelles) {
  const lignes = new Map();
  if (!nouvelles.length) return lignes;
  const { col } = plan;
  const modele = plan.derniere;
  const manque = nouvelles.length - (plan.ligneTotal - 1 - plan.occupee);
  if (manque > 0) {
    f.inserer('ligne', plan.ligneTotal, manque);
    plan.ligneTotal += manque;
  }
  let no = f.nombre(modele, col.no);
  if (Number.isNaN(no)) no = modele - plan.premiere + 1;
  for (const p of nouvelles) {
    const l = ++plan.occupee;
    plan.derniere = l;
    if (!f.lignes.has(l)) f.lignes.set(l, { a: f.lignes.get(modele).a, cellules: new Map() });
    // Ligne visible, sans reste d'une ancienne personne (âge, téléphone...).
    const ligne = f.lignes.get(l);
    ligne.a = ligne.a.replace(/\s+hidden="[^"]*"/, '');
    for (const c of ligne.cellules.keys()) if (c <= plan.dernierRepas) f.poser(l, c, null);
    for (const c of f.lignes.get(modele).cellules.keys()) {
      if (!f.cellule(l, c)) f.poser(l, c, null, { style: f.style(modele, c) });
    }
    if (col.no) f.poser(l, col.no, `<v>${++no}</v>`);
    f.poserTexte(l, col.nom, p.nom);
    if (col.sexe) f.poserTexte(l, col.sexe, p.sexe ?? '');
    if (col.age) f.poserTexte(l, col.age, agePourFiche(p.age));
    if (col.qualite) f.poserTexte(l, col.qualite, p.qualite ?? '');
    if (col.tel && p.tel) {
      const t = telephonePourFiche(p.tel);
      if (t.nombre) f.poser(l, col.tel, `<v>${t.nombre}</v>`); else f.poserTexte(l, col.tel, t.texte);
    }
    lignes.set(p.id, l);
  }
  return lignes;
}

function plusFrequent(liste) {
  const n = new Map();
  for (const x of liste) if (x !== null) n.set(x, (n.get(x) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

function ecrireTotaux(f, plan) {
  const { premiere, ligneTotal, ligneTotalHaut, premierRepas, dernierRepas, col } = plan;
  const colonnes = [];
  for (let c = premierRepas; c <= dernierRepas; c++) colonnes.push(c);
  const somme = new Map(colonnes.map((c) => [c, 0]));
  const styles = [];
  for (let l = premiere; l < ligneTotal; l++) if (f.aFormule(l, col.total)) styles.push(f.style(l, col.total));
  const styleTotal = plusFrequent(styles);

  let general = 0;
  for (let l = premiere; l < ligneTotal; l++) {
    let n = 0;
    for (const c of colonnes) {
      const type = attribut(f.cellule(l, c)?.a ?? '', 't') ?? 'n';
      const v = type === 'n' ? f.nombre(l, c) || 0 : 0;
      n += v;
      somme.set(c, somme.get(c) + v);
    }
    general += n;
    if (n || f.valeur(l, col.nom).trim() || f.aFormule(l, col.total)) {
      f.poserFormule(l, col.total, `SUM(${lettres(premierRepas)}${l}:${lettres(dernierRepas)}${l})`, n, styleTotal);
    }
  }
  const styleBas = f.style(ligneTotal, dernierRepas - 3);
  const styleHaut = ligneTotalHaut && f.style(ligneTotalHaut, dernierRepas - 3);
  for (const c of [...colonnes, col.total]) {
    const n = c === col.total ? general : somme.get(c);
    const L = lettres(c);
    const zone = `SUM(${L}${premiere}:${L}${ligneTotal - 1})`;
    f.poserFormule(ligneTotal, c, zone, n, styleBas);
    if (ligneTotalHaut) f.poserFormule(ligneTotalHaut, c, c === col.total ? zone : `${L}${ligneTotal}`, n, styleHaut);
  }
}

/** Répercute les insertions sur les images, les noms définis et les autres feuilles qui citent PPL. */
async function repercuter(classeur) {
  const { zip, lire, f, ppl, feuilles } = classeur;
  const citePpl = (q) => !!q && nettoyer(q) === 'ppl';
  const suivre = (texte) => f.operations.reduce((s, op) => changerRefs(s, decaler(op), citePpl), texte);

  classeur.classeur = classeur.classeur.replace(/(<definedName\b[^>]*>)([\s\S]*?)(<\/definedName>)/g, (_, a, b, c) => a + suivre(b) + c);
  let citee = false;
  for (const s of feuilles) {
    if (s === ppl) continue;
    const xml = await lire(s.chemin);
    if (!xml || !/<f\b[^>]*>[^<]*PPL/i.test(xml)) continue;
    citee = true;
    remplacer(zip, s.chemin, xml.replace(/(<f\b[^>]*>)([^<]+)(<\/f>)/g, (_, a, b, c) => a + suivre(b) + c));
  }

  // Des formules d'autres feuilles lisent PPL : on demande à Excel de les recalculer.
  if (citee) {
    classeur.classeur = /<calcPr\b/.test(classeur.classeur)
      ? classeur.classeur.replace(/<calcPr\b(?![^>]*fullCalcOnLoad)/, '<calcPr fullCalcOnLoad="1"')
      : classeur.classeur.replace(/<\/definedNames>|<\/sheets>(?![\s\S]*<\/definedNames>)/, (m) => `${m}<calcPr fullCalcOnLoad="1"/>`);
  }
  if (citee || f.operations.length) remplacer(zip, 'xl/workbook.xml', classeur.classeur);
  if (!f.operations.length) return;

  const dossier = ppl.chemin.replace(/[^/]*$/, '');
  const liens = await lire(`${dossier}_rels/${ppl.chemin.slice(dossier.length)}.rels`) ?? '';
  for (const m of liens.matchAll(/<Relationship\b([^>]*?)\/?>/g)) {
    if (!/\/drawing$/.test(attribut(m[1], 'Type'))) continue;
    const t = attribut(m[1], 'Target');
    const chemin = t.startsWith('/') ? t.slice(1) : new URL(t, `http://x/${dossier}`).pathname.slice(1);
    let xml = await lire(chemin);
    if (!xml) continue;
    for (const op of f.operations) {
      const balise = op.sens === 'col' ? 'col' : 'row';
      xml = xml.replace(new RegExp(`(<xdr:${balise}>)(\\d+)(</xdr:${balise}>)`, 'g'), (_, a, n, c) => a + (+n >= op.a - 1 ? Math.max(+n + op.n, op.a - 1) : n) + c);
    }
    remplacer(zip, chemin, xml);
  }
}

/**
 * Écrit les pointages dans une copie du fichier d'origine.
 * @param personnes liste complète ; celles sans `ligne` sont ajoutées à la fin
 * @param repas {[date]: {matin: id[], midi: id[], soir: id[]}}
 * @returns {Promise<Uint8Array>}
 */
export async function ecrireFiche(donnees, { personnes, repas }, JSZip) {
  const classeur = await ouvrir(donnees, JSZip);
  classeur.f.detacherFormules();
  return completer(classeur, personnes, repas);
}

/**
 * Prépare la fiche d'un autre mois à partir de celle-ci : mêmes personnes, dates du
 * nouveau mois, repas vides, jours ajoutés ou enlevés à la fin.
 * @returns {Promise<Uint8Array>}
 */
export async function creerMois(donnees, { personnes, mois }, JSZip) {
  const classeur = await ouvrir(donnees, JSZip);
  const { f, plan, decalageDates } = classeur;
  f.detacherFormules();
  for (const [l, ligne] of f.lignes) {
    if (l < plan.premiere || l >= plan.ligneTotal) continue;
    for (const [c, k] of ligne.cellules) if (c >= plan.premierRepas && c <= plan.dernierRepas && k.x !== null) f.poser(l, c, null);
  }

  const voulus = joursDuMois(mois);
  const cols = [...plan.jours.values()].sort((a, b) => Math.min(...Object.values(a)) - Math.min(...Object.values(b)));
  const trop = cols.length - voulus.length;
  if (trop > 0) {
    enleverJours(f, plan, trop);
    cols.length = voulus.length;
  }
  plan.mois = mois;
  plan.jours = new Map(cols.map((x, i) => [voulus[i], x]));
  for (const [iso, x] of plan.jours) {
    const c = Math.min(...Object.values(x));
    poserDate(f, plan, c, iso, decalageDates);
    for (const k of [1, 2]) if (f.valeur(plan.ligneDates, c + k).trim()) f.poser(plan.ligneDates, c + k, null); // date répétée sur les 3 cases
  }
  return completer(classeur, personnes, {});
}

async function completer(classeur, personnes, repas) {
  const { zip, f, plan, ppl, decalageDates } = classeur;
  for (const iso of joursDuMois(plan.mois)) {
    if (plan.jours.has(iso)) continue;
    ajouterJour(f, plan, iso, decalageDates);
  }

  const { pointages } = lirePointages(f, plan);
  const ligneDe = ajouterPersonnes(f, plan, personnes.filter((p) => !p.ligne));
  for (const p of personnes) if (p.ligne) ligneDe.set(p.id, p.ligne);

  const unsDe = (l) => [...plan.jours.values()].flatMap((j) => REPAS.map((r) => j[r]))
    .filter((c) => f.nombre(l, c) === 1).map((c) => f.style(l, c));
  let secours = null;
  for (let l = plan.derniere; l >= plan.premiere && secours === null; l--) secours = plusFrequent(unsDe(l));
  // Mois encore vide : on prend l'allure des cases de repas déjà là.
  const colonnesRepas = [...plan.jours.values()].flatMap((j) => REPAS.map((r) => j[r]));
  for (let l = plan.derniere; l >= plan.premiere && secours === null; l--) secours = plusFrequent(colonnesRepas.map((c) => f.style(l, c)));

  for (const [iso, cols] of plan.jours) for (const r of REPAS) {
    const avant = pointages.get(`${iso}|${r}`) ?? new Set();
    const apres = new Set((repas[iso]?.[r] ?? []).map((id) => {
      const l = ligneDe.get(id);
      if (!l) throw new Error(`Personne inconnue : ${id}`);
      return l;
    }));
    for (const l of apres) if (!avant.has(l)) f.poser(l, cols[r], '<v>1</v>', { style: plusFrequent(unsDe(l)) ?? secours });
    for (const l of avant) if (!apres.has(l)) f.poser(l, cols[r], null);
    // Un « 1 » écrit comme du texte n'est pas compté par Excel : on en fait un nombre.
    for (const l of apres) if ((attribut(f.cellule(l, cols[r]).a, 't') ?? 'n') !== 'n') f.poser(l, cols[r], '<v>1</v>');
  }

  ecrireTotaux(f, plan);
  remplacer(zip, ppl.chemin, f.xml());
  await repercuter(classeur);

  // L'ordre de calcul mémorisé n'est plus valable : Excel le refait tout seul.
  const chaine = /<Relationship\b[^>]*\/calcChain"[^>]*\/>/;
  if (chaine.test(classeur.liens)) {
    zip.remove('xl/calcChain.xml');
    remplacer(zip, 'xl/_rels/workbook.xml.rels', classeur.liens.replace(chaine, ''));
    const types = await classeur.lire('[Content_Types].xml');
    remplacer(zip, '[Content_Types].xml', types.replace(/<Override\b[^>]*calcChain[^>]*\/>/, ''));
  }
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 6 } });
}
