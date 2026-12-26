// Les écrans. Un écran = une adresse (#/...), pour que le bouton retour du
// téléphone fonctionne et qu'on retrouve sa place en rouvrant l'appli.
import { creerMois, lireFiche, ecrireFiche, joursDuMois, ErreurFiche, REPAS } from './excel.js';
import { preparer, chercher, proches } from './recherche.js';
import { creerSauvegarde, lireSauvegarde, ErreurSauvegarde } from './sauvegarde.js';
import * as stock from './stockage.js';
import { ICONES, ETAPES, signe } from './icones.js';

const racine = document.getElementById('ecran');
const zipOutil = () => window.JSZip;
const NOMS = { matin: 'Matin', midi: 'Midi', soir: 'Soir' };
const COULEURS = { matin: '#FAC775', midi: '#993C1D', soir: '#3C3489' };
const ETATS = { vide: 'Pas commencé', commence: 'À confirmer', confirme: 'Confirmé' };
const EXCEL = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

// ---------------------------------------------------------------- état en mémoire

const etat = { fiches: [], fiche: null, listes: new Map(), parId: new Map(), index: [], frequence: new Map() };
let annonce = null; // message montré une fois sur l'accueil
let enAttente = null; // fiche ou sauvegarde lue, pas encore acceptée
let dernierFichier = null; // dernier fichier produit
let pretSansInternet = false;

async function charger() {
  etat.fiches = (await stock.lireFiches()).sort((a, b) => a.mois.localeCompare(b.mois));
  const mois = await stock.lireReglage('mois');
  etat.fiche = etat.fiches.find((f) => f.mois === mois) ?? etat.fiches.at(-1) ?? null;
  const listes = etat.fiche ? await stock.lireListes(etat.fiche.mois) : [];
  etat.listes = new Map(listes.map((l) => [l.cle, l]));
  indexer();
}

function indexer() {
  const personnes = etat.fiche?.personnes ?? [];
  etat.parId = new Map(personnes.map((p) => [p.id, p]));
  etat.index = preparer(personnes);
  etat.frequence = new Map(Object.entries(etat.fiche?.habitudes ?? {})); // ceux qui mangeaient souvent le mois d'avant
  for (const l of etat.listes.values()) for (const id of l.ids) etat.frequence.set(id, (etat.frequence.get(id) ?? 0) + 1);
}

const liste = (date, repas) => etat.listes.get(stock.cleListe(date, repas)) ?? stock.listeVide(stock.cleListe(date, repas));
const etatListe = (l) => (!l.ids.length ? 'vide' : l.confirmee ? 'confirme' : 'commence');

const canal = 'BroadcastChannel' in window ? new BroadcastChannel('repas') : null;
canal?.addEventListener('message', async () => {
  const mois = etat.fiche?.mois;
  await charger();
  if (etat.fiche?.mois !== mois) aller('/', true); else if (rafraichir) rafraichir(); else afficher();
});

// Les écritures passent l'une après l'autre, dans l'ordre des gestes.
let file = Promise.resolve();
function enregistrer(fn) {
  const p = file.then(fn).then((r) => { canal?.postMessage('change'); return r; });
  file = p.catch(() => {});
  return p;
}
function retenir(l) {
  const avant = etat.listes.get(l.cle)?.ids ?? [];
  for (const id of avant) etat.frequence.set(id, (etat.frequence.get(id) ?? 1) - 1);
  for (const id of l.ids) etat.frequence.set(id, (etat.frequence.get(id) ?? 0) + 1);
  etat.listes.set(l.cle, l);
}

// ---------------------------------------------------------------- textes

const h = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const pluriel = (n, mot) => `${n.toLocaleString('fr-FR')} ${mot}${n > 1 ? 's' : ''}`;
const format = (options) => { const f = new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', ...options }); return (iso) => f.format(new Date(`${iso}T00:00:00Z`)); };
const dateLongue = format({ weekday: 'long', day: 'numeric', month: 'long' });
const jourCourt = format({ weekday: 'short' });
const nomMois = (mois) => format({ month: 'long', year: 'numeric' })(`${mois}-01`);
const duMois = (mois) => { const m = nomMois(mois); return `${/^[aeiouh]/.test(m) ? "d'" : 'de '}${m}`; }; // d'avril, de mai
const moisPlus = (mois, n) => { const [a, m] = mois.split('-').map(Number); return new Date(Date.UTC(a, m - 1 + n, 1)).toISOString().slice(0, 7); };
const surOrdi = () => matchMedia('(pointer: fine) and (min-width: 700px)').matches;
const appareil = () => (surOrdi() ? 'ordinateur' : 'téléphone');
const majuscule = (t) => t[0].toUpperCase() + t.slice(1);
const nb2 = (n) => String(n).padStart(2, '0');
const isoLocal = (d) => `${d.getFullYear()}-${nb2(d.getMonth() + 1)}-${nb2(d.getDate())}`;
const aujourdhui = () => isoLocal(new Date());
const dateHeure = (iso) => { const d = new Date(iso); return `${dateLongue(isoLocal(d))} à ${d.getHours()}\u00a0h\u00a0${nb2(d.getMinutes())}`; };
const pourFichier = (d = new Date()) => `${nb2(d.getDate())}-${nb2(d.getMonth() + 1)}-${d.getFullYear()} a ${nb2(d.getHours())}h${nb2(d.getMinutes())}`;
const joursDepuis = (iso) => Math.floor((Date.now() - Date.parse(iso)) / 864e5);

function telephone(tel) {
  const t = String(tel ?? '');
  return /^\d{9}$/.test(t) ? `0${t.slice(0, 3)}\u00a0${t.slice(3, 6)}\u00a0${t.slice(6)}` : t;
}
const infos = (p) => [p.qualite, telephone(p.tel)].filter(Boolean).join(' · ') || (p.no ? `N° ${p.no}` : 'Nouveau nom');

// ---------------------------------------------------------------- navigation

let rafraichir = null; // mise à jour légère de l'écran en cours
const actions = {}; // actions de l'écran en cours, appelées par data-action

function aller(adresse, remplacer = false) {
  const { n = 0, accueil } = history.state ?? {};
  if (remplacer) history.replaceState({ n, accueil }, '', `#${adresse}`);
  else history.pushState({ n: n + 1, accueil }, '', `#${adresse}`);
  afficher();
}
/** Revient au vrai accueil, pour que « retour » ne ramène pas dans une étape déjà finie. */
function versAccueil(adresse = '/') {
  const { n = 0, accueil } = history.state ?? {};
  if (accueil === undefined || accueil >= n) aller(adresse, true); else history.go(accueil - n);
}
function retour(parent) {
  if (history.state?.n > 0) history.back(); else aller(parent, true);
}
addEventListener('popstate', () => afficher());

// Un double appui ne doit jamais agir sur ce qui vient de s'afficher sous le doigt.
let sourdJusqua = 0;
const ignorerDoubleAppui = () => { sourdJusqua = performance.now() + 400; };

function montrer(html, gestes = {}, repas = null) {
  ignorerDoubleAppui();
  rafraichir = null;
  for (const k of Object.keys(actions)) delete actions[k];
  Object.assign(actions, gestes);
  racine.innerHTML = html;
  scrollTo(0, 0);
  document.querySelector('meta[name=theme-color]').content = COULEURS[repas] ?? '#ffffff';
}

racine.addEventListener('click', (e) => {
  const b = e.target.closest('[data-action]');
  if (e.timeStamp < sourdJusqua) return;
  if (b && !b.disabled) actions[b.dataset.action]?.(b.dataset.valeur, b);
});

function afficher() {
  const [, ecran = '', date, repas] = location.hash.slice(1).split('/');
  const valable = etat.fiche && REPAS.includes(repas) && joursDuMois(etat.fiche.mois).includes(date);
  if (valable && ecran === 'pointage') return ecranPointage(date, repas);
  if (valable && ecran === 'liste') return ecranListe(date, repas);
  if (valable && ecran === 'verifier') return ecranListe(date, repas, true);
  if (valable && ecran === 'nouveau') return ecranNouveau(date, repas);
  if (valable && ecran === 'fin') return ecranFin(date, repas);
  if (etat.fiche && ecran === 'telecharger') return ecranTelecharger();
  if (ecran === 'sauvegardee' && dernierFichier) return ecranSauvegardeFaite();
  if (etat.fiche && ecran === 'mois') return ecranMois();
  if (etat.fiche && ecran === 'preparer' && /^\d{4}-(0[1-9]|1[0-2])$/.test(date)) return ecranPreparer(date);
  if (ecran === 'sauvegarde') return ecranSauvegarde();
  if (etat.fiche && ecran === 'sauvegarder') return ecranSauvegarder();
  if (ecran === 'confirmer' && enAttente?.type === 'fiche') return ecranConfirmer();
  if (ecran === 'remplacer' && enAttente?.type === 'fiche') return ecranRemplacer();
  if (ecran === 'restaurer' && enAttente?.type === 'sauvegarde') return ecranRestaurer();
  history.replaceState({ n: history.state?.n ?? 0, accueil: history.state?.n ?? 0 }, '');
  return etat.fiche ? ecranAccueil(ecran === 'jour' ? date : null) : ecranVide();
}

const titre = (texte) => `<div class="titre"><button class="rond" data-action="retour" aria-label="Retour">${ICONES.retour}</button><h1>${texte}</h1></div>`;
const message = (type, texte) => `<div class="message ${type}" role="status">${type === 'bien' ? ICONES.ok : type === 'alerte' ? ICONES.attention : ''}<div>${texte}</div></div>`;

/** Lance une action longue en bloquant le bouton, et explique tout problème simplement. */
async function patienter(bouton, fn) {
  const texte = bouton?.innerHTML;
  if (bouton) { bouton.disabled = true; bouton.textContent = 'Un instant…'; }
  try { await fn(); } catch (e) {
    const clair = e instanceof ErreurFiche || e instanceof ErreurSauvegarde;
    if (!clair) console.error(e);
    signaler(clair ? e.message : "Cela n'a pas marché. Tes pointages sont toujours là. Essaie encore une fois.");
  } finally { if (bouton?.isConnected) { bouton.disabled = false; bouton.innerHTML = texte; } }
}
function signaler(texte) {
  racine.querySelector('.message.erreur')?.remove();
  const page = racine.querySelector('.page, .corps') ?? racine;
  page.insertAdjacentHTML('afterbegin', `<div class="message alerte erreur" role="alert">${ICONES.attention}<div>${h(texte)}</div></div>`);
  page.firstElementChild.scrollIntoView({ block: 'nearest' });
}

function choisirFichier(types, suite, bouton) {
  const i = document.createElement('input');
  i.type = 'file';
  i.accept = types;
  i.hidden = true;
  document.body.append(i);
  i.addEventListener('cancel', () => i.remove());
  i.addEventListener('change', () => {
    const f = i.files[0];
    i.remove();
    if (f) patienter(bouton, async () => suite(await f.arrayBuffer(), f.name));
  });
  i.click();
}

// ---------------------------------------------------------------- première ouverture

let moisChoisi = aujourdhui().slice(0, 7);
let anneeVue = 0; // année des cases ; 0 = celle du mois choisi

/** Une case par mois, année par année. */
function casesMois(choisi, etatDe) {
  const annee = anneeVue || +choisi.slice(0, 4);
  return `<div class="annee"><button class="rond" data-action="annee" data-valeur="${annee - 1}" aria-label="Année ${annee - 1}">${ICONES.retour}</button>
      <b>${annee}</b><button class="rond suivante" data-action="annee" data-valeur="${annee + 1}" aria-label="Année ${annee + 1}">${ICONES.retour}</button></div>
    <div class="mois">${Array.from({ length: 12 }, (_, i) => {
      const m = `${annee}-${nb2(i + 1)}`;
      const [type, texte] = etatDe?.(m) ?? ['', ''];
      return `<button class="${type}" data-action="mois" data-valeur="${m}" aria-pressed="${m === choisi}"><b>${h(format({ month: 'long' })(`${m}-01`))}</b>${texte ? `<span>${texte}</span>` : ''}</button>`;
    }).join('')}</div>`;
}
/** Redessine l'écran sans remonter en haut de la page. */
const sansBouger = (fn) => { const y = scrollY; fn(); scrollTo(0, y); sourdJusqua = 0; };

const gestesFichier = {
  choisir: (_, b) => choisirFichier(`.xlsx,${EXCEL},application/octet-stream`, lireFicheChoisie, b),
  deposer: (f) => patienter(racine.querySelector('[data-action=choisir]'), async () => lireFicheChoisie(await f.arrayBuffer(), f.name)),
};
async function lireFicheChoisie(donnees, nom) {
  enAttente = { type: 'fiche', donnees, nom, lue: await lireFiche(donnees, zipOutil()) };
  aller('/confirmer');
}
// Sur ordinateur, on peut aussi glisser le fichier sur la page.
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => { e.preventDefault(); const f = e.dataTransfer?.files[0]; if (f) actions.deposer?.(f); });

function ecranVide() {
  montrer(`<div class="page accueil-vide">
    <img src="icones/icone-192.png" alt="">
    <h1>Pointer les repas chauds</h1>
    <div class="depot"><p class="consigne">Dépose ici le fichier Excel du mois de :</p>
      ${casesMois(moisChoisi)}
      <button class="bouton fort" data-action="choisir">Choisir le fichier ${h(duMois(moisChoisi))}</button></div>
    <p class="sous-date" id="pret">${pretSansInternet ? "L'appli est prête à marcher sans internet." : ''}</p>
    <button class="lien" data-action="restaurer">J'ai une sauvegarde</button>
  </div>`, {
    ...gestesFichier,
    annee: (a) => { anneeVue = +a; sansBouger(ecranVide); },
    mois: (m) => { moisChoisi = m; sansBouger(ecranVide); },
    restaurer: (_, b) => choisirSauvegarde(b),
  });
}

function ecranMois() {
  const ouvert = etat.fiche.mois;
  montrer(`<div class="page">${titre('Les mois')}
    <p>${surOrdi() ? 'Clique sur' : 'Touche'} un mois pour l'ouvrir.</p>
    ${casesMois(ouvert, (m) => (m === ouvert ? ['pret', `${ICONES.ok}Ouvert`] : etat.fiches.some((f) => f.mois === m) ? ['pret', `${ICONES.ok}Prêt`] : ['', 'Vide']))}
    <button class="lien" data-action="choisir">Mettre un autre fichier Excel pour ${h(nomMois(ouvert))}</button>
  </div>`, {
    ...gestesFichier,
    choisir: (_, b) => { moisChoisi = ouvert; gestesFichier.choisir(_, b); },
    deposer: (f) => { moisChoisi = ouvert; gestesFichier.deposer(f); },
    retour: () => { anneeVue = 0; retour('/'); },
    annee: (a) => { anneeVue = +a; sansBouger(ecranMois); },
    mois: (m) => patienter(null, () => ouvrirMois(m)),
  });
}

/** Ouvre un mois déjà là, ou propose de le préparer. */
async function ouvrirMois(mois) {
  const fiche = etat.fiches.find((f) => f.mois === mois);
  if (!fiche) return aller(`/preparer/${mois}`);
  // Préparé en avance : on reprend les noms ajoutés depuis dans le mois d'avant.
  const source = etat.fiches.find((f) => f.mois === fiche.depuis);
  if (source && source.personnes.length > fiche.personnes.length && await preparerMois(source, mois, true)) return;
  await enregistrer(() => stock.ecrireReglage('mois', mois));
  await charger();
  anneeVue = 0;
  versAccueil();
}

function ecranPreparer(mois) {
  if (etat.fiches.some((f) => f.mois === mois)) return aller('/mois', true);
  moisChoisi = mois;
  const avant = etat.fiches.filter((f) => f.mois < mois).at(-1);
  const du = h(duMois(mois));
  montrer(`<div class="page">${titre(h(majuscule(nomMois(mois))))}
    ${avant ? `<p class="question">Tu confirmes que nous allons travailler pour le mois ${du} ?</p>
      <div class="fichier"><div>Personnes<b>Les mêmes que ${h(nomMois(avant.mois))} (${avant.personnes.length})</b></div>
        <div>Repas<b>Tout à zéro</b></div></div>
      <button class="bouton oui" data-action="oui">${ICONES.ok}Oui, je confirme</button>
      <button class="bouton" data-action="choisir">Non, j'ai un autre fichier Excel</button>
      <p class="centre">Le mois ${h(duMois(avant.mois))} reste dans l'appli.</p>`
    : `<div class="depot"><p class="consigne">Dépose ici le fichier Excel du mois ${du}.</p>
      <button class="bouton fort" data-action="choisir">Choisir le fichier Excel</button></div>`}
  </div>`, { ...gestesFichier, retour: () => retour('/mois'), oui: (_, b) => patienter(b, () => preparerMois(avant, mois)) });
}

/** Rend `false` si le mois contient déjà des repas ou des noms à lui : on n'y touche pas. */
async function preparerMois({ mois: ancien }, mois, refaire = false) {
  await file;
  const fiches = await stock.lireFiches(); // une autre fenêtre a pu ajouter un nom
  const { personnes } = fiches.find((f) => f.mois === ancien);
  const donnees = await creerMois(await stock.lireFichier(ancien), { personnes, mois }, zipOutil());
  const lue = await lireFiche(donnees, zipOutil());
  const nom = (p) => p.nom.replace(/\s+/g, ' ').trim();
  if (lue.mois !== mois || lue.personnes.length !== personnes.length || lue.personnes.some((p, i) => nom(p) !== nom(personnes[i]))
    || Object.values(lue.repas).some((j) => REPAS.some((r) => j[r].length))) {
    throw new ErreurFiche("Le nouveau mois n'est pas juste, il n'a pas été créé. Tes pointages sont toujours là. Demande de l'aide.");
  }
  const compte = new Map();
  for (const l of await stock.lireListes(ancien)) for (const id of l.ids) compte.set(id, (compte.get(id) ?? 0) + 1);
  const habitudes = Object.fromEntries(personnes.map((p, i) => [lue.personnes[i].id, compte.get(p.id) ?? 0]));
  const fiche = { mois, personnes: lue.personnes, importeLe: new Date().toISOString(), dernierExport: null, habitudes, depuis: ancien };
  const fait = await enregistrer(() => stock.preparerFiche(fiche, donnees.buffer.slice(donnees.byteOffset, donnees.byteOffset + donnees.byteLength), refaire));
  if (!fait && refaire) return false;
  if (!fait) await enregistrer(() => stock.ecrireReglage('mois', mois)); // déjà préparé par une autre fenêtre
  else annonce = ['bien', `${h(majuscule(nomMois(mois)))} est prêt : ${pluriel(personnes.length, 'personne')}, repas à zéro.`];
  await charger();
  anneeVue = 0;
  versAccueil();
  return true;
}

function ecranConfirmer() {
  const { lue, nom } = enAttente;
  const repas = Object.values(lue.repas).reduce((n, j) => n + REPAS.reduce((x, r) => x + j[r].length, 0), 0);
  const pareil = lue.mois === moisChoisi;
  const du = h(duMois(lue.mois));
  montrer(`<div class="page">${titre(pareil ? "C'est bien ce fichier ?" : "Ce n'est pas le bon mois")}
    <div class="fichier"><div>Fichier<b>${h(nom)}</b></div>
      <div>Mois<b>${h(nomMois(lue.mois))}</b></div>
      <div>Dedans<b>${pluriel(lue.personnes.length, 'personne')}, ${repas.toLocaleString('fr-FR')} repas</b></div></div>
    ${pareil ? `<p class="question">Tu confirmes que c'est avec ce fichier que nous allons travailler pour le mois ${du} ?</p>
      <button class="bouton oui" data-action="oui">${ICONES.ok}Oui, je confirme</button>
      <button class="bouton" data-action="retour">Non, choisir un autre fichier</button>`
    : `${message('alerte', `Tu as choisi le mois ${h(duMois(moisChoisi))}, mais ce fichier est celui du mois ${du}.`)}
      <button class="bouton fort" data-action="retour">Choisir un autre fichier</button>
      <button class="bouton" data-action="oui">Travailler pour le mois ${du}</button>`}
  </div>`, {
    retour: () => retour('/'),
    oui: (_, b) => (etat.fiches.some((f) => f.mois === lue.mois) ? aller('/remplacer') : patienter(b, accepterFiche)),
  });
}

async function accepterFiche() {
  const { lue, donnees } = enAttente;
  const listes = [];
  let total = 0;
  for (const [date, jour] of Object.entries(lue.repas)) for (const r of REPAS) {
    if (!jour[r].length) continue;
    total += jour[r].length;
    listes.push({ ...stock.listeVide(stock.cleListe(date, r)), ids: jour[r] });
  }
  const fiche = { mois: lue.mois, personnes: lue.personnes, importeLe: new Date().toISOString(), dernierExport: null };
  await enregistrer(() => stock.enregistrerFiche(fiche, donnees, listes));
  navigator.storage?.persist?.().catch(() => {});
  enAttente = null;
  anneeVue = 0;
  const cases = lue.etranges.length;
  annonce = cases
    ? ['alerte', `Fichier prêt : ${pluriel(lue.personnes.length, 'personne')}, ${total.toLocaleString('fr-FR')} repas. ${cases > 1 ? `${cases} cases n'ont pas été comprises` : "Une case n'a pas été comprise"} et ne sont pas comptées ici : ${h(lue.etranges.slice(0, 6).join(', '))}${cases > 6 ? '…' : ''}`]
    : ['bien', `Fichier prêt : ${pluriel(lue.personnes.length, 'personne')}, ${total.toLocaleString('fr-FR')} repas.`];
  await charger();
  versAccueil();
}

function ecranRemplacer() {
  const { lue } = enAttente;
  const ancienne = etat.fiches.find((f) => f.mois === lue.mois);
  montrer(`<div class="page">
    ${titre('Remplacer la fiche ?')}
    <p class="question">L'appli a déjà une fiche pour ${h(nomMois(lue.mois))}.</p>
    ${message('alerte', `Si tu la remplaces, les pointages, les confirmations et les noms ajoutés dans l'appli pour ce mois seront effacés.${ancienne.dernierExport ? ` Dernier téléchargement : ${dateHeure(ancienne.dernierExport)}.` : " Tu ne l'as jamais téléchargée."}`)}
    <button class="bouton fort" data-action="garder">Garder ma fiche actuelle</button>
    <button class="bouton" data-action="remplacer">Remplacer par la nouvelle</button>
  </div>`, {
    retour: () => retour('/'),
    garder: () => { enAttente = null; versAccueil(); },
    remplacer: (_, b) => patienter(b, accepterFiche),
  });
}

// ---------------------------------------------------------------- accueil

function ecranAccueil(demande) {
  const jours = joursDuMois(etat.fiche.mois);
  const auj = aujourdhui();
  const date = jours.includes(demande) ? demande : jours.includes(auj) ? auj : auj < jours[0] ? jours[0] : jours.at(-1);
  const ici = etat.fiche.mois;
  const fini = auj.slice(0, 7) > ici;
  const tot = auj.slice(0, 7) < ici; // mois préparé en avance
  const connus = etat.fiches.map((f) => f.mois).filter((m) => m <= auj.slice(0, 7));
  const suite = tot ? connus.at(-1) : connus.filter((m) => m > ici).at(-1) ?? moisPlus(ici, 1);
  const { dernierExport, importeLe } = etat.fiche;
  const attente = joursDepuis(dernierExport ?? importeLe);
  const quand = date === auj ? "Aujourd'hui" : date > auj ? "Ce jour n'est pas encore arrivé" : '';

  montrer(`<div class="page">
    ${annonce ? message(...annonce) : ''}
    ${fini ? `<div class="mois-fini"><p>Le mois ${h(duMois(ici))} est fini. On travaille pour ${h(nomMois(suite))} ?</p>
      <button class="bouton fort" data-action="suite">Oui, ${h(nomMois(suite))}</button></div>` : ''}
    ${tot ? `<div class="mois-fini"><p>Le mois ${h(duMois(ici))} n'a pas encore commencé.</p>
      ${suite ? `<button class="bouton fort" data-action="suite">Revenir à ${h(nomMois(suite))}</button>` : ''}</div>` : ''}
    <div><h1 class="date">${h(dateLongue(date))}</h1><p class="sous-date">${quand}</p></div>
    <div class="jours" role="group" aria-label="Choisir un jour">${jours.map((j) => {
      const etats = REPAS.map((r) => etatListe(liste(j, r)));
      return `<button class="jour" data-action="jour" data-valeur="${j}" aria-pressed="${j === date}"
        aria-label="${h(dateLongue(j))} : ${REPAS.map((r, i) => `${NOMS[r]} ${ETATS[etats[i]]}`).join(', ')}">
        ${h(jourCourt(j))}<b>${+j.slice(8)}</b><span class="signes">${etats.map(signe).join('')}</span></button>`;
    }).join('')}</div>
    <div class="cases">${REPAS.map((r) => {
      const l = liste(date, r);
      const e = etatListe(l);
      return `<button class="case ${r}" data-action="repas" data-valeur="${r}">${ICONES[r]}<span class="nom">${NOMS[r]}</span>
        <span class="droite"><span class="combien">${pluriel(l.ids.length, 'personne')}</span>
        <span class="etat">${signe(e)}${ETATS[e]}</span></span></button>`;
    }).join('')}</div>
    <div class="bas">
      ${attente > 3 ? message('alerte', `Pense à télécharger le fichier Excel : ${dernierExport ? `la dernière fois, c'était il y a ${attente} jours` : "tu ne l'as pas encore fait"}.`) : ''}
      <button class="bouton fort" data-action="telecharger"><span>Télécharger le fichier Excel<small>pour voir le pointage</small></span></button>
      <p>${dernierExport ? `Dernier téléchargement : ${h(dateHeure(dernierExport))}` : 'Pas encore téléchargé'}</p>
      <button class="bouton" data-action="voirmois">Voir les mois</button>
      <button class="lien" data-action="sauvegarde">Sauvegarde</button>
    </div>
  </div>`, {
    jour: (j) => { const x = racine.querySelector('.jours').scrollLeft; aller(`/jour/${j}`, true); racine.querySelector('.jours').scrollLeft = x; sourdJusqua = 0; },
    repas: (r) => aller(liste(date, r).confirmee ? `/liste/${date}/${r}` : `/pointage/${date}/${r}`),
    telecharger: () => aller('/telecharger'),
    suite: (_, b) => patienter(b, () => ouvrirMois(suite)),
    voirmois: () => { anneeVue = 0; aller('/mois'); },
    sauvegarde: () => aller('/sauvegarde'),
  });
  annonce = null;
  const bande = racine.querySelector('.jours');
  const choisi = bande.querySelector('[aria-pressed=true]');
  bande.scrollLeft = choisi.offsetLeft - bande.offsetLeft - (bande.clientWidth - choisi.offsetWidth) / 2;
}

// ---------------------------------------------------------------- haut coloré d'un repas

function hautRepas(date, repas, { compteur = true, boutons = '' } = {}) {
  return `<header class="haut"><div class="ligne">
    <button class="rond" data-action="retour" aria-label="Retour">${ICONES.retour}</button>
    <div class="quoi"><h1>${ICONES[repas]}${NOMS[repas]}</h1><div class="quand">${h(dateLongue(date))}</div></div>
    ${compteur ? `<div class="compteur" aria-label="Nombre de pointés">${liste(date, repas).ids.length}</div>` : ''}
  </div>${boutons ? `<div class="actions">${boutons}</div>` : ''}</header>`;
}
const boutonFini = '<button class="fini" data-action="fini">J\'ai terminé</button>';

// ---------------------------------------------------------------- pointage

const LIMITE = 40;
let recherche = { cle: '', texte: '' }; // gardée si on va sur « Nouveau nom » et qu'on revient

function ecranPointage(date, repas) {
  const cle = stock.cleListe(date, repas);
  if (recherche.cle !== cle) recherche = { cle, texte: '' };
  let annuler = null;

  montrer(`<div class="repas fixe ${repas}">
    ${hautRepas(date, repas, { boutons: `<button data-action="voir">Voir les pointés</button>${boutonFini}` })}
    <div class="recherche"><input id="nom" type="text" inputmode="text" enterkeyhint="done" autocomplete="off" autocorrect="off" autocapitalize="characters" spellcheck="false"
      aria-label="Chercher un nom" placeholder="Nom ou fin du téléphone" value="${h(recherche.texte)}"></div>
    <div class="bande" role="status"><span>${surOrdi() ? 'Tape quelques lettres, puis clique sur le nom. Ou descends avec la flèche ↓ et tape Entrée.' : 'Tape quelques lettres, puis touche le nom.'}</span></div>
    <div class="resultats"></div>
  </div>`, {
    retour: () => retour('/'),
    voir: () => aller(`/liste/${date}/${repas}`),
    fini: () => aller(`/fin/${date}/${repas}`),
    pointer: (id) => pointer(id),
    annuler: () => annuler?.(),
    nouveau: () => { recherche.texte = champ.value; aller(`/nouveau/${date}/${repas}`); },
  }, repas);

  const champ = racine.querySelector('#nom');
  const zone = racine.querySelector('.resultats');
  const bande = racine.querySelector('.bande');

  const dire = (type, texte, surAnnuler = null) => {
    annuler = surAnnuler;
    if (type === 'alerte' || !champ.value) racine.firstElementChild.classList.remove('saisie');
    bande.className = `bande ${type}`;
    bande.innerHTML = `<span>${texte}</span>${surAnnuler ? '<button data-action="annuler">Annuler</button>' : ''}`;
  };
  let vise = -1; // nom choisi avec les flèches du clavier
  const viser = (n) => {
    const noms = [...zone.querySelectorAll('.personne')];
    if (!noms.length) return;
    noms[vise]?.classList.remove('visee');
    vise = Math.max(0, Math.min(n, noms.length - 1));
    noms[vise].classList.add('visee');
    noms[vise].scrollIntoView({ block: 'nearest' });
  };
  const lister = () => {
    vise = -1;
    const l = liste(date, repas);
    const rangs = new Map(l.ids.map((id, i) => [id, i + 1]));
    const texte = champ.value.trim();
    racine.firstElementChild.classList.toggle('saisie', !!texte);
    let trouves = chercher(etat.index, texte, etat.frequence);
    if (!texte) trouves = [...trouves.filter((p) => !rangs.has(p.id)), ...trouves.filter((p) => rangs.has(p.id))];
    zone.innerHTML = `${trouves.length ? `<ul class="personnes">${trouves.slice(0, LIMITE).map((p) => {
      const n = rangs.get(p.id);
      return `<li><button class="personne ${n ? 'faite' : ''}" data-action="pointer" data-valeur="${h(p.id)}"><span class="qui"><span class="nom">${h(p.nom)}</span><span class="info">${h(infos(p))}</span></span>${n ? `<span class="deja">${signe('confirme')}Déjà pointé</span>` : ''}</button></li>`;
    }).join('')}</ul>` : `<p class="suite">Aucun nom ne correspond.</p>`}
      ${trouves.length > LIMITE ? `<p class="suite">Il y a encore ${trouves.length - LIMITE} noms. Tape plus de lettres pour les trouver.</p>` : ''}
      <button class="bouton" data-action="nouveau">${ICONES.ajouter}Ajouter ce nom</button>`;
    return trouves;
  };
  rafraichir = () => {
    racine.querySelector('.compteur').textContent = liste(date, repas).ids.length;
    lister();
  };

  async function pointer(id) {
    ignorerDoubleAppui();
    champ.value = recherche.texte = ''; // tout de suite : on peut déjà taper le nom suivant
    const p = etat.parId.get(id);
    const etaitConfirmee = liste(date, repas).confirmee;
    let nouveau = false;
    try {
      const l = await enregistrer(() => stock.modifierListe(cle, (x) => { nouveau = stock.pointerDans(x, id); return nouveau; }));
      retenir(l);
      if (!champ.isConnected) return;
      const rang = l.ids.indexOf(id) + 1;
      ignorerDoubleAppui();
      rafraichir();
      zone.scrollTop = 0;
      if (!nouveau) return dire('alerte', `${h(p.nom)} est déjà pointé (n° ${rang})`);
      dire('bien', `${rang}. ${h(p.nom)}, pointé${etaitConfirmee ? ' · liste à confirmer de nouveau' : ''}`, async () => {
        annuler = null;
        try {
          retenir(await enregistrer(() => stock.modifierListe(cle, (x) => stock.retirerDe(x, id))));
          rafraichir();
          dire('', `Annulé : ${h(p.nom)} n'est plus pointé.`);
        } catch { dire('alerte', "L'annulation n'a pas marché. Essaie encore."); }
      });
    } catch (e) {
      console.error(e);
      dire('alerte', `${h(p.nom)} n'a PAS été enregistré. Essaie encore.`);
    }
  }

  champ.addEventListener('input', () => { recherche.texte = champ.value; lister(); zone.scrollTop = 0; });
  champ.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); return viser(vise + (e.key === 'ArrowDown' ? 1 : -1)); }
    if (e.key !== 'Enter') return;
    e.preventDefault();
    if (e.repeat) return; // touche restée appuyée
    // Entrée pointe le nom choisi avec les flèches, ou le seul nom possible.
    const choisi = zone.querySelector('.visee');
    if (choisi) return pointer(choisi.dataset.valeur);
    const trouves = lister();
    if (champ.value.trim() && trouves.length === 1) pointer(trouves[0].id);
  });
  // Toucher un nom ou « Annuler » ne ferme pas le clavier.
  for (const z of [zone, bande]) z.addEventListener('mousedown', (e) => { if (e.target.closest('button')) e.preventDefault(); });

  lister();
  if (annonceNouveau?.cle === cle) {
    const { p, rang, connu } = annonceNouveau;
    dire('bien', `${rang}. ${h(p.nom)}, ${connu ? 'pointé' : 'ajouté et pointé'}`, async () => {
      annuler = null;
      try {
        if (connu) {
          retenir(await enregistrer(() => stock.modifierListe(cle, (x) => stock.retirerDe(x, p.id))));
          rafraichir();
          return dire('', `Annulé : ${h(p.nom)} n'est plus pointé.`);
        }
        const { fiche, liste: l } = await enregistrer(() => stock.annulerAjout(etat.fiche.mois, p.id, cle));
        remplacerFiche(fiche);
        retenir(l);
        indexer();
        rafraichir();
        dire('', `Annulé : ${h(p.nom)} n'est plus dans la liste.`);
      } catch { dire('alerte', "L'annulation n'a pas marché. Essaie encore."); }
    });
  }
  annonceNouveau = null;
  champ.focus({ preventScroll: true });
}

let annonceNouveau = null;
function remplacerFiche(fiche) {
  etat.fiches = etat.fiches.map((f) => (f.mois === fiche.mois ? fiche : f));
  etat.fiche = fiche;
}

// ---------------------------------------------------------------- nouveau nom

function ecranNouveau(date, repas) {
  const cle = stock.cleListe(date, repas);
  const qualites = [...new Set(etat.fiche.personnes.map((p) => p.qualite).filter(Boolean))].sort();
  const depart = /\d/.test(recherche.texte) ? '' : recherche.texte.trim().toUpperCase();
  montrer(`<div class="repas ${repas}">${hautRepas(date, repas)}
    <div class="corps">
      <label class="champ">Nom complet<input id="nom" type="text" autocomplete="off" autocapitalize="characters" spellcheck="false" value="${h(depart)}"></label>
      <div id="proches"></div>
      <details><summary>Sexe, âge, qualité, téléphone (facultatif)</summary><div>
        <fieldset class="choix"><legend>Sexe</legend>
          <label><input type="radio" name="sexe" value="F">Femme</label><label><input type="radio" name="sexe" value="M">Homme</label></fieldset>
        <label class="champ">Âge<input id="age" type="text" inputmode="numeric" maxlength="3" autocomplete="off"></label>
        <label class="champ">Qualité<input id="qualite" type="text" list="qualites" autocomplete="off" autocapitalize="characters"></label>
        <datalist id="qualites">${qualites.map((q) => `<option value="${h(q)}">`).join('')}</datalist>
        <label class="champ">Téléphone<input id="tel" type="tel" autocomplete="off"></label>
      </div></details>
      <button class="bouton fort" data-action="ajouter"></button>
    </div></div>`, {
    retour: () => retour(`/pointage/${date}/${repas}`),
    ajouter: (_, b) => ajouter(b),
    pointer: (id, b) => patienter(b, async () => {
      const l = await enregistrer(() => stock.modifierListe(cle, (x) => stock.pointerDans(x, id)));
      retenir(l);
      recherche.texte = '';
      annonceNouveau = { cle, p: etat.parId.get(id), rang: l.ids.indexOf(id) + 1, connu: true };
      retour(`/pointage/${date}/${repas}`);
    }),
  }, repas);

  const champ = racine.querySelector('#nom');
  const bouton = racine.querySelector('[data-action=ajouter]');
  const comparer = () => {
    const l = liste(date, repas);
    const noms = proches(etat.index, champ.value);
    racine.querySelector('#proches').innerHTML = noms.length ? `<h2>C'est peut-être l'une de ces personnes :</h2><ul class="personnes">${noms.map((p) => {
      const deja = l.ids.includes(p.id);
      return `<li><button class="personne ${deja ? 'faite' : ''}" data-action="pointer" data-valeur="${h(p.id)}" ${deja ? 'disabled' : ''}><span class="qui"><span class="nom">${h(p.nom)}</span><span class="info">${h(infos(p))}</span></span>${deja ? `<span class="deja">${signe('confirme')}Déjà pointé</span>` : ''}</button></li>`;
    }).join('')}</ul>` : '';
    bouton.textContent = noms.length ? 'Non, ajouter ce nom' : 'Ajouter ce nom';
    bouton.disabled = !/\p{L}{2}/u.test(champ.value);
  };
  const ajouter = (b) => patienter(b, async () => {
    const v = (id) => racine.querySelector(id)?.value.replace(/\s+/g, ' ').trim() ?? '';
    const p = {
      id: `N${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`, ligne: null, no: '', nom: v('#nom').toUpperCase(),
      sexe: v('[name=sexe]:checked'), age: v('#age'), qualite: v('#qualite').toUpperCase(), tel: v('#tel').replace(/[\s.-]/g, '').replace(/^(\+|00)?243(?=\d{9}$)|^0(?=\d{9}$)/, ''),
    };
    const { fiche, liste: l } = await enregistrer(() => stock.ajouterEtPointer(etat.fiche.mois, p, cle));
    remplacerFiche(fiche);
    retenir(l);
    indexer();
    recherche.texte = '';
    annonceNouveau = { cle, p, rang: l.ids.length };
    retour(`/pointage/${date}/${repas}`);
  });
  champ.addEventListener('input', comparer);
  comparer();
  if (!depart) champ.focus();
}

// ---------------------------------------------------------------- liste des pointés

/** `verifier` : le nombre n'est pas le même que sur le papier, on compare nom par nom. */
function ecranListe(date, repas, verifier = false) {
  const cle = stock.cleListe(date, repas);
  let annuler = null;
  montrer(`<div class="repas fixe ${repas}">
    ${hautRepas(date, repas, { boutons: `<button data-action="pointer">Ajouter quelqu'un</button>${verifier ? '<button class="fini" data-action="confirmer">Je confirme</button>' : boutonFini}` })}
    <div class="bande" role="status"></div>
    <div class="resultats"></div></div>`, {
    retour: () => retour('/'),
    pointer: () => aller(`/pointage/${date}/${repas}`, history.state?.n > 1),
    fini: () => aller(`/fin/${date}/${repas}`),
    confirmer: (_, b) => patienter(b, () => confirmerListe(date, repas, liste(date, repas).ids.length)),
    annuler: () => annuler?.(),
    retirer: async (id) => {
      const nom = etat.parId.get(id).nom;
      let place = -1;
      ignorerDoubleAppui();
      const etait = liste(date, repas).confirmee;
      try {
        retenir(await enregistrer(() => stock.modifierListe(cle, (x) => { place = x.ids.indexOf(id); return stock.retirerDe(x, id); })));
        if (place < 0) return;
        ignorerDoubleAppui();
        rafraichir();
        dire('', `${h(nom)}, retiré${etait ? '. La liste est à confirmer de nouveau.' : ''}`, async () => {
          annuler = null;
          try {
            retenir(await enregistrer(() => stock.modifierListe(cle, (x) => stock.pointerDans(x, id, place))));
            rafraichir();
            dire('bien', `${h(nom)} est de nouveau pointé.`);
          } catch { dire('alerte', "Cela n'a pas marché. Essaie encore."); }
        });
      } catch { dire('alerte', `${h(nom)} n'a pas pu être retiré. Essaie encore.`); }
    },
  }, repas);
  const bande = racine.querySelector('.bande');
  const zone = racine.querySelector('.resultats');
  const dire = (type, texte, surAnnuler = null) => {
    annuler = surAnnuler;
    bande.className = `bande ${type}`;
    bande.innerHTML = `<span>${texte}</span>${surAnnuler ? '<button data-action="annuler">Annuler</button>' : ''}`;
  };
  rafraichir = () => {
    const l = liste(date, repas);
    racine.querySelector('.compteur').textContent = l.ids.length;
    zone.innerHTML = l.ids.length ? `<ol class="personnes">${l.ids.map((id, i) => {
      const p = etat.parId.get(id);
      return `<li class="personne"><span class="numero">${i + 1}.</span><span class="qui"><span class="nom">${h(p.nom)}</span><span class="info">${h(infos(p))}</span></span><button class="retirer" data-action="retirer" data-valeur="${h(id)}" aria-label="Retirer ${h(p.nom)}">Retirer</button></li>`;
    }).join('')}</ol>` : '<p class="suite">Personne n\'est encore pointé.</p>';
  };
  rafraichir();
  const l = liste(date, repas);
  if (verifier) dire('consigne', 'Voici les noms, dans ton ordre. Compare avec ta liste papier : retire qui est en trop, ajoute qui manque.');
  else if (l.confirmee) dire('bien', 'Liste confirmée');
  else dire('', 'Compare avec ta liste papier.');
}

// ---------------------------------------------------------------- fin de liste

async function confirmerListe(date, repas, n) {
  // On confirme seulement ce que l'agent a sous les yeux.
  const l = await enregistrer(() => stock.modifierListe(stock.cleListe(date, repas), (x) => {
    if (!x.ids.length || x.ids.length !== n) return false;
    x.confirmee = true;
  }));
  retenir(l);
  if (!l.confirmee) return aller(`/fin/${date}/${repas}`, true);
  annonce = ['bien', `${NOMS[repas]} confirmé : ${pluriel(n, 'personne')}.`];
  versAccueil(`/jour/${date}`);
}

function ecranFin(date, repas) {
  const n = liste(date, repas).ids.length;
  montrer(`<div class="repas ${repas}">${hautRepas(date, repas, { compteur: false })}<div class="corps">
    <div class="total"><b>${n}</b><span>personne${n > 1 ? 's' : ''} pointée${n > 1 ? 's' : ''}</span></div>
    ${n ? `<p class="question">Est-ce le même nombre que sur ta liste papier ?</p>
      <button class="bouton oui" data-action="oui">${ICONES.ok}Oui, je confirme</button>
      <button class="bouton" data-action="non">Non, vérifier la liste</button>`
    : `<p class="question">Tu ne peux pas confirmer une liste vide.</p>
      <button class="bouton fort" data-action="pointer">Pointer quelqu'un</button>`}</div></div>`, {
    retour: () => retour(`/pointage/${date}/${repas}`),
    pointer: () => aller(`/pointage/${date}/${repas}`, true),
    oui: (_, b) => patienter(b, () => confirmerListe(date, repas, n)),
    non: () => aller(`/verifier/${date}/${repas}`),
  }, repas);
}

// ---------------------------------------------------------------- télécharger l'Excel

/** « Du 1 au 3 décembre : matin, midi, soir » : jours qui se suivent regroupés. */
function listesAConfirmer() {
  const groupes = [];
  for (const j of joursDuMois(etat.fiche.mois)) {
    const repas = REPAS.filter((r) => etatListe(liste(j, r)) === 'commence').map((r) => NOMS[r].toLowerCase()).join(', ');
    const n = +j.slice(8);
    const g = groupes.at(-1);
    if (repas && g && g.repas === repas && g.fin === n - 1) g.fin = n;
    else if (repas) groupes.push({ debut: n, fin: n, repas });
  }
  const mois = format({ month: 'long' })(`${etat.fiche.mois}-01`);
  const j = (n) => (n === 1 ? '1er' : n);
  return groupes.map((g) => `${g.debut === g.fin ? `Le ${j(g.debut)}` : `Du ${j(g.debut)} au ${g.fin}`} ${mois} : ${g.repas}`);
}

function telecharger(nom, donnees, type) {
  if (dernierFichier) URL.revokeObjectURL(dernierFichier.adresse);
  dernierFichier = { nom, adresse: URL.createObjectURL(new Blob([donnees], { type })) };
  lancerTelechargement();
}
function lancerTelechargement() {
  const a = document.createElement('a');
  a.href = dernierFichier.adresse;
  a.download = dernierFichier.nom;
  document.body.append(a);
  a.click();
  a.remove();
}

function ecranTelecharger(fait = '') {
  const reste = listesAConfirmer();
  montrer(`<div class="page">${titre('Télécharger le fichier Excel')}
    ${fait ? message('bien', `Fichier téléchargé. Ouvre-le pour vérifier le pointage.`) : ''}
    ${fait ? `<div class="fichier"><div>Nom du fichier<b>${h(fait)}</b></div><div>Dossier<b>Téléchargements</b>${surOrdi() ? '' : 'Sur certains téléphones : « Download ».'}</div></div>` : ''}
    ${reste.length ? `${message('alerte', 'Listes à confirmer :')}<ul class="lignes">${reste.map((t) => `<li>${h(t)}</li>`).join('')}</ul>` : message('bien', 'Toutes les listes commencées sont confirmées.')}
    ${fait ? `<button class="bouton fort" data-action="accueil">Retour à l'accueil</button>
      <button class="lien" data-action="encore">Télécharger encore une fois</button>`
    : `<p class="question">Télécharge le fichier Excel pour vérifier le pointage.</p>
      <button class="bouton fort" data-action="telecharger">Télécharger le fichier Excel</button>`}
  </div>`, { retour: () => retour('/'), accueil: () => versAccueil(), encore: lancerTelechargement, telecharger: (_, b) => patienter(b, produireExcel) });
}

async function produireExcel() {
  await file;
  const { mois } = etat.fiche;
  const repas = {};
  for (const l of etat.listes.values()) if (l.ids.length) (repas[l.date] ??= {})[l.repas] = l.ids;
  const sortie = await ecrireFiche(await stock.lireFichier(mois), { personnes: etat.fiche.personnes, repas }, zipOutil());

  // On relit le fichier avant de le donner : mêmes personnes, mêmes nombres.
  const relue = await lireFiche(sortie, zipOutil());
  const juste = relue.personnes.length === etat.fiche.personnes.length
    && joursDuMois(mois).every((j) => REPAS.every((r) => relue.repas[j][r].length === (repas[j]?.[r]?.length ?? 0)));
  if (!juste) throw new ErreurFiche("L'Excel produit n'est pas juste, il n'a pas été donné. Tes pointages sont toujours là. Fais une sauvegarde et demande de l'aide.");

  const nomDuMois = nomMois(mois).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
  const nom = `Fiche de pointage ${nomDuMois} - ${pourFichier()}.xlsx`;
  telecharger(nom, sortie, EXCEL);
  remplacerFiche(await enregistrer(() => stock.modifierFiche(mois, (f) => { f.dernierExport = new Date().toISOString(); })));
  ecranTelecharger(nom);
}

// Pas de bouton « Partager » : Chrome sur Android refuse d'envoyer les .xlsx et les .zip,
// tout en répondant qu'il peut le faire.
function ecranSauvegardeFaite() {
  const { nom } = dernierFichier;
  montrer(`<div class="page">${titre('Sauvegarde enregistrée')}
    <div class="fichier"><div>Nom du fichier<b>${h(nom)}</b></div><div>Dossier<b>Téléchargements</b>${surOrdi() ? '' : 'Sur certains téléphones : « Download ».'}</div></div>
    <h2>Pour l'envoyer par WhatsApp</h2>
    <ol class="etapes">${[surOrdi() ? 'Ouvre la discussion et clique sur le <b>+</b> ou le <b>trombone</b>.' : 'Ouvre la discussion et touche le <b>trombone</b>.', `${surOrdi() ? 'Clique sur' : 'Touche'} <b>Document</b>.`, 'Choisis le fichier de sauvegarde, puis <b>envoie</b>.'].map((t, i) => `<li>${ETAPES[i]}<span>${i + 1}. ${t}</span></li>`).join('')}</ol>
    ${message('alerte', `Garde ce fichier ailleurs que sur cet appareil${surOrdi() ? ', par exemple sur une clé USB' : ''}. Il contient des noms et des numéros de téléphone : ne le donne qu'à une personne de confiance.`)}
    <button class="bouton fort" data-action="accueil">Retour à l'accueil</button>
    <button class="lien" data-action="encore">Enregistrer le fichier encore une fois</button>
  </div>`, {
    retour: () => retour('/'), accueil: () => versAccueil(), encore: lancerTelechargement,
  });
}

// ---------------------------------------------------------------- sauvegarde

function ecranSauvegarde() {
  montrer(`<div class="page">${titre('Sauvegarde')}
    <p>Pour tout retrouver si ${surOrdi() ? "l'" : 'le '}${appareil()} est perdu ou remplacé.</p>
    ${etat.fiche ? '<button class="bouton" data-action="sauvegarder">Sauvegarder</button>' : ''}
    <button class="bouton" data-action="restaurer">Restaurer</button>
  </div>`, {
    retour: () => retour('/'),
    sauvegarder: () => aller('/sauvegarder'),
    restaurer: (_, b) => choisirSauvegarde(b),
  });
}

function ecranSauvegarder() {
  montrer(`<div class="page">${titre('Sauvegarder')}
    <p>Le fichier contient tout : les fiches, les repas, l'ordre des noms et les confirmations.</p>
    ${message('alerte', "Attention : ce fichier contient des noms et des numéros de téléphone. Ne l'envoie qu'à une personne de confiance.")}
    <button class="bouton fort" data-action="oui">Sauvegarder</button>
  </div>`, {
    retour: () => retour('/sauvegarde'),
    oui: (_, b) => patienter(b, async () => {
      await file;
      telecharger(`Sauvegarde repas ${pourFichier()}.zip`, await creerSauvegarde(await stock.toutLire(), zipOutil()), 'application/zip');
      aller('/sauvegardee', true);
    }),
  });
}

const choisirSauvegarde = (bouton) => choisirFichier('.zip,application/zip,application/x-zip-compressed,application/octet-stream', async (donnees) => {
  enAttente = { type: 'sauvegarde', tout: await lireSauvegarde(donnees, zipOutil()) };
  aller('/restaurer');
}, bouton);

function ecranRestaurer() {
  const { tout } = enAttente;
  const repas = tout.listes.reduce((n, l) => n + l.ids.length, 0);
  montrer(`<div class="page">${titre('Restaurer cette sauvegarde ?')}
    <div class="fichier"><div>Faite le<b>${h(dateHeure(tout.date))}</b></div>
      <div>Contient<b>${tout.fiches.map((f) => `${h(nomMois(f.mois))} : ${pluriel(f.personnes.length, 'personne')}`).join('<br>')}<br>${repas.toLocaleString('fr-FR')} repas pointés</b></div></div>
    ${etat.fiche ? message('alerte', "Tout ce qui est dans l'appli maintenant sera effacé et remplacé par cette sauvegarde.") : ''}
    <button class="bouton ${etat.fiche ? '' : 'fort'}" data-action="oui">${etat.fiche ? 'Oui, tout remplacer' : 'Restaurer'}</button>
    <button class="bouton ${etat.fiche ? 'fort' : ''}" data-action="non">Annuler</button>
  </div>`, {
    retour: () => retour('/'),
    non: () => { enAttente = null; versAccueil(); },
    oui: (_, b) => patienter(b, async () => {
      await enregistrer(() => stock.toutRemplacer(tout));
      navigator.storage?.persist?.().catch(() => {});
      enAttente = null;
      annonce = ['bien', 'Sauvegarde restaurée.'];
      await charger();
      versAccueil();
    }),
  });
}

// ---------------------------------------------------------------- démarrage

let jourVu = aujourdhui();
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || jourVu === aujourdhui()) return;
  jourVu = aujourdhui();
  if (/^(#\/?)?$|^#\/jour/.test(location.hash)) aller('/', true);
});

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').then(() => navigator.serviceWorker.ready).then(() => {
    pretSansInternet = true;
    const p = document.getElementById('pret');
    if (p) p.textContent = "L'appli est prête à marcher sans internet.";
  }).catch(() => {});
}

try {
  await charger();
  afficher();
} catch (e) {
  console.error(e);
  racine.innerHTML = `<div class="page">${message('alerte', "L'appli ne peut pas lire ses données. Ferme-la, puis ouvre-la de nouveau. Si tu navigues en mode privé, utilise une fenêtre normale.")}</div>`;
}
