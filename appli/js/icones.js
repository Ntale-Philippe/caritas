const svg = (dedans, classe = '') =>
  `<svg class="icone ${classe}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${dedans}</svg>`;

export const ICONES = {
  matin: svg('<path d="M2 18h20M6 18a6 6 0 0 1 12 0M12 3v5M9 5.5 12 2.5l3 3M4.2 10.2l1.6 1.6M19.8 10.2l-1.6 1.6M7 22h10"/>'),
  midi: svg('<circle cx="12" cy="12" r="4.5"/><path d="M12 1.5v3M12 19.5v3M1.5 12h3M19.5 12h3M4.6 4.6l2.1 2.1M17.3 17.3l2.1 2.1M4.6 19.4l2.1-2.1M17.3 6.7l2.1-2.1"/>'),
  soir: svg('<path d="M20.5 14.5A8.8 8.8 0 0 1 9.5 3.5a8.8 8.8 0 1 0 11 11z"/>'),
  retour: svg('<path d="M20 12H5M11 5l-7 7 7 7"/>'),
  ok: svg('<path d="M4 12.5 9.5 18 20 6.5"/>'),
  attention: svg('<path d="M12 3 1.8 20.5h20.4zM12 9.5v5M12 17.6v.1"/>'),
  ajouter: svg('<path d="M12 4v16M4 12h16"/>'),
};

const SIGNES = {
  vide: '<circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" stroke-width="2"/>',
  commence: '<circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8 2a6 6 0 0 0 0 12z" fill="currentColor"/>',
  confirme: '<path d="M2 8.5 6.2 13 14 3.5" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>',
};
export const signe = (etat) => `<svg class="signe ${etat}" viewBox="0 0 16 16" aria-hidden="true">${SIGNES[etat]}</svg>`;

// Trois dessins simples pour joindre le fichier dans une discussion.
const telephone = (dedans) =>
  `<svg class="dessin" viewBox="0 0 96 96" aria-hidden="true"><rect x="14" y="4" width="68" height="88" rx="9" fill="#fff" stroke="#1a1a1a" stroke-width="3"/>${dedans}</svg>`;
export const ETAPES = [
  telephone('<rect x="22" y="14" width="34" height="10" rx="5" fill="#d9d9d9"/><rect x="40" y="29" width="34" height="10" rx="5" fill="#d9d9d9"/><rect x="21" y="66" width="54" height="18" rx="9" fill="#f2f2f2" stroke="#8a8a8a" stroke-width="1.5"/><circle cx="62" cy="75" r="14" fill="#fac775"/><path d="m68 74-6.5 6.5a4 4 0 0 1-5.7-5.7l7.2-7.2a2.7 2.7 0 0 1 3.8 3.8l-6.900 6.900" fill="none" stroke="#1a1a1a" stroke-width="2" stroke-linecap="round"/>'),
  telephone('<rect x="21" y="44" width="54" height="40" rx="6" fill="#f2f2f2"/><circle cx="34" cy="60" r="10" fill="#fac775"/><path d="M30.500 54.500h4.500l3 3v8h-7.500z" fill="#fff" stroke="#1a1a1a" stroke-width="1.600" stroke-linejoin="round"/><rect x="28" y="74" width="12" height="3" rx="1.500" fill="#1a1a1a"/><circle cx="62" cy="60" r="8" fill="#d9d9d9"/><rect x="56" y="74" width="12" height="3" rx="1.500" fill="#b5b5b5"/>'),
  telephone('<rect x="21" y="16" width="54" height="16" rx="4" fill="#fac775" stroke="#1a1a1a" stroke-width="1.600"/><path d="M26 20h5l3 3v6h-8z" fill="#fff" stroke="#1a1a1a" stroke-width="1.400" stroke-linejoin="round"/><rect x="39" y="22" width="30" height="4" rx="2" fill="#1a1a1a"/><rect x="21" y="37" width="54" height="12" rx="4" fill="#f2f2f2"/><circle cx="64" cy="74" r="11" fill="#1a1a1a"/><path d="m59 69 11 5-11 5 2-5z" fill="#fff"/>'),
];
