// Tout est gardé sur l'appareil, dans IndexedDB. Chaque pointage est une petite
// écriture complète : l'appli peut être fermée à tout moment.

const attendre = (r) => new Promise((ok, non) => { r.onsuccess = () => ok(r.result); r.onerror = () => non(r.error); });

let base;
function ouvrir() {
  base ??= new Promise((ok, non) => {
    const r = indexedDB.open('repas-caritas', 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore('fiches', { keyPath: 'mois' });
      r.result.createObjectStore('fichiers', { keyPath: 'mois' });
      r.result.createObjectStore('listes', { keyPath: 'cle' }).createIndex('mois', 'mois');
      r.result.createObjectStore('reglages', { keyPath: 'nom' });
    };
    r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); base = null; }; r.result.onclose = () => { base = null; }; ok(r.result); };
    r.onerror = () => { base = null; non(r.error); };
  });
  return base;
}

/** Exécute `fn` dans une transaction et n'est fini que lorsque tout est écrit sur l'appareil. */
async function transaction(noms, mode, fn) {
  const commencer = async () => (await ouvrir()).transaction(noms, mode, { durability: 'strict' });
  // Android peut fermer la base quand l'appli dort : on la rouvre une fois.
  const t = await commencer().catch(() => { base = null; return commencer(); });
  const fin = new Promise((ok, non) => { t.oncomplete = ok; t.onabort = t.onerror = () => non(t.error); });
  fin.catch(() => {});
  let resultat;
  try { resultat = await fn(...noms.map((n) => t.objectStore(n))); } catch (e) { try { t.abort(); } catch { /* déjà finie */ } throw e; }
  await fin;
  return resultat;
}

export const cleListe = (date, repas) => `${date}|${repas}`;
export const listeVide = (cle) => ({
  cle, mois: cle.slice(0, 7), date: cle.slice(0, 10), repas: cle.slice(11), ids: [], confirmee: false,
});

export const lireFiches = () => transaction(['fiches'], 'readonly', (f) => attendre(f.getAll()));
export const lireListes = (mois) => transaction(['listes'], 'readonly', (l) => attendre(l.index('mois').getAll(mois)));
export const lireFichier = async (mois) => (await transaction(['fichiers'], 'readonly', (f) => attendre(f.get(mois))))?.donnees;

export const lireReglage = async (nom) => (await transaction(['reglages'], 'readonly', (r) => attendre(r.get(nom))))?.valeur;
export const ecrireReglage = (nom, valeur) => transaction(['reglages'], 'readwrite', (r) => { r.put({ nom, valeur }); });

/** Enregistre une fiche importée. Remplace tout ce qui existait pour ce mois. */
export const enregistrerFiche = (fiche, donnees, listes) =>
  transaction(['fiches', 'fichiers', 'listes', 'reglages'], 'readwrite', async (f, d, l, r) => {
    for (const cle of await attendre(l.index('mois').getAllKeys(fiche.mois))) l.delete(cle);
    f.put(fiche);
    d.put({ mois: fiche.mois, donnees });
    for (const x of listes) l.put(x);
    r.put({ nom: 'mois', valeur: fiche.mois });
  });

/** Enregistre un mois tout neuf, seulement s'il n'existe pas, ou s'il est encore vide avec `refaire`. */
export const preparerFiche = (fiche, donnees, refaire) =>
  transaction(['fiches', 'fichiers', 'listes', 'reglages'], 'readwrite', async (f, d, l, r) => {
    const deja = await attendre(f.get(fiche.mois));
    const listes = await attendre(l.index('mois').getAll(fiche.mois));
    if (deja && (!refaire || listes.some((x) => x.ids.length) || deja.personnes.some((p) => !p.ligne))) return false;
    f.put(fiche);
    d.put({ mois: fiche.mois, donnees });
    r.put({ nom: 'mois', valeur: fiche.mois });
    return true;
  });

export const modifierFiche = (mois, fn) => transaction(['fiches'], 'readwrite', async (f) => {
  const fiche = await attendre(f.get(mois));
  fn(fiche);
  f.put(fiche);
  return fiche;
});

/** Relit la liste, la change et l'écrit d'un seul bloc (sûr même avec deux fenêtres ouvertes). */
export const modifierListe = (cle, fn) => transaction(['listes'], 'readwrite', async (l) => {
  const liste = (await attendre(l.get(cle))) ?? listeVide(cle);
  if (fn(liste) !== false) l.put(liste);
  return liste;
});

/** Ajoute une personne à la banque de noms et la pointe, ensemble ou pas du tout. */
export const ajouterEtPointer = (mois, personne, cle) => transaction(['fiches', 'listes'], 'readwrite', async (f, l) => {
  const fiche = await attendre(f.get(mois));
  const liste = (await attendre(l.get(cle))) ?? listeVide(cle);
  fiche.personnes.push(personne);
  pointerDans(liste, personne.id);
  f.put(fiche);
  l.put(liste);
  return { fiche, liste };
});

/** Défait `ajouterEtPointer`. La personne reste si elle a été pointée ailleurs entre-temps. */
export const annulerAjout = (mois, id, cle) => transaction(['fiches', 'listes'], 'readwrite', async (f, l) => {
  const fiche = await attendre(f.get(mois));
  const listes = await attendre(l.index('mois').getAll(mois));
  const liste = listes.find((x) => x.cle === cle);
  retirerDe(liste, id);
  l.put(liste);
  if (!listes.some((x) => x.ids.includes(id))) {
    fiche.personnes = fiche.personnes.filter((p) => p.id !== id);
    f.put(fiche);
  }
  return { fiche, liste };
});

/** Toute modification fait revenir la liste à « À confirmer ». */
export function pointerDans(liste, id, position = liste.ids.length) {
  if (liste.ids.includes(id)) return false;
  liste.ids.splice(position, 0, id);
  liste.confirmee = false;
  return true;
}
export function retirerDe(liste, id) {
  const i = liste.ids.indexOf(id);
  if (i < 0) return false;
  liste.ids.splice(i, 1);
  liste.confirmee = false;
  return true;
}

export const toutLire = () => transaction(['fiches', 'fichiers', 'listes', 'reglages'], 'readonly', async (f, d, l, r) => ({
  fiches: await attendre(f.getAll()), fichiers: await attendre(d.getAll()),
  listes: await attendre(l.getAll()), reglages: await attendre(r.getAll()),
}));

export const toutRemplacer = (tout) => transaction(['fiches', 'fichiers', 'listes', 'reglages'], 'readwrite', (...magasins) => {
  ['fiches', 'fichiers', 'listes', 'reglages'].forEach((nom, i) => {
    magasins[i].clear();
    for (const x of tout[nom]) magasins[i].put(x);
  });
});
