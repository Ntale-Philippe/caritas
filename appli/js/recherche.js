// Recherche de noms : tolère accents, ordre des mots, petites fautes, et les
// derniers chiffres du téléphone.

const plat = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const mots = (s) => plat(s).split(/[^a-z0-9]+/).filter(Boolean);
/** Même écriture pour les lettres qu'on confond : ph/f, y/i, c/k/q, lettres doublées. */
const son = (m) => m.replace(/ph/g, 'f').replace(/y/g, 'i').replace(/[cq]/g, 'k').replace(/(.)\1+/g, '$1');
const chiffres = (s) => String(s ?? '').replace(/\D/g, '');

/** Nombre de fautes entre `a` et le début de `b` (ou `b` entier si `entier`). */
function fautes(a, b, entier = false) {
  let avant2 = null;
  let avant = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const ligne = [i];
    for (let j = 1; j <= b.length; j++) {
      let n = Math.min(avant[j] + 1, ligne[j - 1] + 1, avant[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (avant2 && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) n = Math.min(n, avant2[j - 2] + 1);
      ligne[j] = n;
    }
    avant2 = avant;
    avant = ligne;
  }
  return entier ? avant[b.length] : Math.min(...avant);
}

/** Note d'un mot cherché contre un mot du nom : 0 = aucun rapport. */
function noteMot(q, qs, m) {
  if (q === m.mot) return 100;
  if (m.mot.startsWith(q)) return 90;
  if (qs === m.son) return 85;
  if (m.son.startsWith(qs)) return 80;
  if (qs.length >= 4) {
    if (fautes(qs, m.son, true) <= 1 || fautes(q, m.mot, true) <= 1) return 65;
    if (fautes(qs, m.son) <= 1 || fautes(q, m.mot) <= 1) return 60;
  }
  if (q.length >= 3 && m.mot.includes(q)) return 50;
  return 0;
}

export function preparer(personnes) {
  return personnes.map((p) => ({
    p, tel: chiffres(p.tel), colle: son(mots(p.nom).join('')),
    mots: mots(p.nom).map((mot) => ({ mot, son: son(mot) })),
  }));
}

function noter(fiche, cherches) {
  let total = 0;
  const libres = [...fiche.mots];
  for (const { q, qs } of cherches) {
    const chiffre = /^\d+$/.test(q) && !fiche.mots.some((m) => m.mot === q);
    if (chiffre) {
      // Fin du numéro d'abord, puis numéro complet avec ou sans le 0 du début.
      const n = q.length < 3 ? 0 : fiche.tel.endsWith(q) ? 100
        : q.length >= 5 && fiche.tel.includes(q.replace(/^(00)?243(?=\d)|^0/, '')) ? 90 : 0;
      if (!n) return 0;
      total += n;
      continue;
    }
    let meilleur = 0;
    let ou = -1;
    libres.forEach((m, i) => { const n = noteMot(q, qs, m); if (n > meilleur) { meilleur = n; ou = i; } });
    if (!meilleur) return 0;
    libres.splice(ou, 1);
    total += meilleur;
  }
  return total / cherches.length;
}

/**
 * @param index résultat de `preparer`
 * @param frequence Map id -> nombre de repas
 * @returns personnes, meilleures correspondances d'abord puis celles qui mangent souvent
 */
export function chercher(index, texte, frequence = new Map()) {
  const souvent = (a, b) => (frequence.get(b.p.id) ?? 0) - (frequence.get(a.p.id) ?? 0) || a.p.nom.localeCompare(b.p.nom, 'fr');
  // Un numéro tapé avec des espaces reste un seul numéro.
  const cherches = mots(plat(texte).replace(/(\d)[\s.+-]+(?=\d)/g, '$1')).map((q) => ({ q, qs: son(q) }))
    .sort((a, b) => b.q.length - a.q.length); // les mots longs choisissent d'abord
  if (!cherches.length) return [...index].sort(souvent).map((x) => x.p);
  const colle = /\d/.test(texte) ? '' : son(mots(texte).join(''));
  const notes = [];
  for (const x of index) {
    let note = noter(x, cherches);
    if (!note && colle.length >= 4 && x.colle.includes(colle)) note = 55; // espace oublié ou en trop
    if (note) notes.push({ ...x, note });
  }
  return notes.sort((a, b) => b.note - a.note || souvent(a, b)).map((x) => x.p);
}

/** Noms qui ressemblent à un nouveau nom, pour éviter les doublons. */
export function proches(index, nom, max = 5) {
  const q = mots(nom).filter((m) => m.length > 1).map(son);
  if (!q.length) return [];
  const notes = [];
  for (const x of index) {
    const ressemble = (a, b) => 1 - fautes(a, b, true) / Math.max(a.length, b.length);
    const parMot = q.map((m) => Math.max(0, ...x.mots.map((n) => ressemble(m, n.son)))).sort((a, b) => b - a);
    const n = Math.min(2, parMot.length);
    // Deux mots proches suffisent : la fiche a parfois un prénom de plus ou de moins.
    const note = Math.max(parMot.slice(0, n).reduce((a, b) => a + b, 0) / n, ressemble(q.join(''), x.colle));
    if (note >= 0.72) notes.push({ p: x.p, note });
  }
  return notes.sort((a, b) => b.note - a.note).slice(0, max).map((x) => x.p);
}
