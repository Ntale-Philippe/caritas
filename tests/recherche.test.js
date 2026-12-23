import test from 'node:test';
import assert from 'node:assert/strict';
import { preparer, chercher, proches } from '../appli/js/recherche.js';

const P = [
  ['a', 'MOKENDO PHILIPE', '812345678'], ['b', 'MOKENDO PHILOMENE', '812340000'], ['c', 'KABWIZI YANNICK', '991112233'],
  ['d', 'TSHELANDI Béatrice', ''], ['e', 'DE LOFEMBA JEAN PIERRE', '855555678'], ['f', 'BOSSANGO CYRILLE', '800000001'],
  ['g', 'KALOMBERI KABUTA', ''], ['h', 'ZORIBA JEANNOT 2', ''],
].map(([id, nom, tel]) => ({ id, nom, tel }));
const index = preparer(P);
const ids = (t, f) => chercher(index, t, f).map((p) => p.id);

test('ordre des mots, majuscules, accents, espaces', () => {
  assert.equal(ids('philippe mokendo')[0], 'a');
  assert.deepEqual(ids('  BEATRICE   tshelandi '), ['d']);
  assert.deepEqual(ids('béa'), ['d']);
});
test('petites fautes : ph/f, y/i, c/k, lettres doublées, une lettre fausse', () => {
  assert.deepEqual(ids('filipe'), ['a']);
  assert.deepEqual(ids('ianik'), ['c']);
  assert.deepEqual(ids('kabwisi'), ['c']);
  assert.deepEqual(ids('sirile').concat(ids('kirile')), ['f', 'f']);
  assert.deepEqual(ids('bosango'), ['f']);
  assert.deepEqual(ids('mokenod filipe'), ['a']);
});
test('espace oublié ou en trop', () => {
  assert.deepEqual(ids('jeanpierre'), ['e']);
  assert.deepEqual(ids('kab wizi'), ['c']);
});
test('derniers chiffres du téléphone', () => {
  assert.deepEqual(ids('678').sort(), ['a', 'e']);
  assert.deepEqual(ids('5678').sort(), ['a', 'e']);
  assert.deepEqual(ids('2233'), ['c']);
  assert.deepEqual(ids('mok 678'), ['a']);
  assert.deepEqual(ids('0812 345 678'), ['a']);
  assert.deepEqual(ids('+243 812 345 678'), ['a']);
  assert.deepEqual(ids('12'), []);
});
test('meilleures correspondances puis habitués', () => {
  assert.deepEqual(ids('mokendo', new Map([['b', 9]])), ['b', 'a']);
  assert.deepEqual(ids('mokendo philipe', new Map([['b', 9]]))[0], 'a');
  assert.equal(ids('', new Map([['f', 3]]))[0], 'f');
});
test('un nom tapé exactement est toujours trouvé', () => {
  assert.deepEqual(ids('ka kalomberi'), ['g']);
  assert.deepEqual(ids('zoriba jeannot 2'), ['h']);
  assert.deepEqual(ids('phxlomene'), ['b']);
  for (const p of P) assert.equal(ids(p.nom)[0], p.id);
});
test('rien ne correspond', () => assert.deepEqual(ids('xwuk'), []));
test('noms proches pour éviter un doublon', () => {
  assert.equal(proches(index, 'MOKENDOH FILIPPE')[0].id, 'a');
  assert.equal(proches(index, 'Lofemba Jean')[0].id, 'e');
  assert.deepEqual(proches(index, 'WXUZQ RTGH'), []);
});
