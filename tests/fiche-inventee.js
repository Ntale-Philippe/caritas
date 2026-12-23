// Fabrique une fiche avec des noms INVENTÉS, mais avec les mêmes pièges que la vraie :
// formules partagées, textes en sharedStrings et en inlineStr, cellules absentes,
// totaux manquants, titres de repas variables, mois arrêté au 30.
import { readFileSync } from 'node:fs';
const m = { exports: {} };
new Function('module', 'exports', readFileSync(new URL('../appli/lib/jszip.min.js', import.meta.url), 'utf8'))(m, m.exports);
export const JSZip = m.exports;

const NOMS = ['ZORIBA', 'KELUMBO', 'TANDRIKO', 'MOVESSA', 'BALIRUNDI', 'NGOZELI', 'PHAKODI', 'WETSHIMO', 'LISOMBARA', 'YAKOLEMBE', 'DJUMAPILO', 'OKERENDA', 'SIVANGOLA', 'RUZIBANDE', 'FATAKULE'];
const POSTNOMS = ['BOSANGO', 'LITUKA', 'MANDEVO', 'KASIPORE', 'TSHELANDI', 'WOMBILO', 'ISANGURA', 'NDEKOLA', 'MUPEZI', 'AZANDORI', 'LOFEMBA'];
const PRENOMS = ['Philippe', 'Chantal', 'Cyrille', 'Annette', 'Joseph', 'Mireille', 'Yannick', 'Béatrice', 'Emmanuel', 'Solange', 'Kévin', 'Odette', 'Fidèle'];
const QUALITES = ['PRESTATAIRE', 'HYGIENISTE ', 'INFIRMIER', 'AMBULANCIER', 'MEDECIN', 'CHAUFFEUR', 'BIOLOGISTE'];
const TITRES = ['Pt. Dej', 'P. Dj', 'P.Dj'];

const L = (n) => (n > 26 ? L(Math.floor((n - 1) / 26)) : '') + String.fromCharCode(65 + ((n - 1) % 26));
const x = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

export function nomInvente(i) {
  return `${NOMS[i % 15]} ${POSTNOMS[(i * 7) % 11]} ${PRENOMS[(i * 5) % 13]}`;
}

export async function fabriquerFiche({ personnes = 335, jours = 30, premierJour = 46357, ligneTotal = 416, joursPointes = 21, sansTotalApres = 260 } = {}) {
  const ss = [];
  const S = (t) => { let i = ss.indexOf(t); if (i < 0) i = ss.push(t) - 1; return `<v>${i}</v>`; };
  const fin = 7 + jours * 3;
  const CT = fin + 1;
  const derniere = 7 + personnes;
  let hasard = 7;
  const alea = () => (hasard = (hasard * 16807) % 2147483647) / 2147483647;

  const colonnes = Array(CT + 1).fill(0);
  const lignes = [];
  let ligneTotaux = 0;
  for (let r = 8; r <= derniere; r++) {
    const i = r - 8;
    const nu = r > sansTotalApres; // lignes « nues », comme en bas de la vraie fiche
    const t = (c, texte, s) => (nu
      ? `<c r="${c}${r}" s="${s}" t="inlineStr"><is><t>${x(texte)}</t></is></c>`
      : `<c r="${c}${r}" s="${s}" t="s">${S(texte)}</c>`);
    const habitue = i % 5 === 0;
    let n = 0;
    let c = `<c r="A${r}" s="1"><v>${i + 1}</v></c>${t('B', i === 40 ? nomInvente(12) + ' ' : nomInvente(i), 1)}${t('C', i % 3 ? 'M' : 'F', 1)}`;
    if (i % 4) c += t('D', `${20 + (i % 40)} ANS`, 1);
    if (i % 20) c += `<c r="F${r}" s="1"><v>${800000000 + i}</v></c>`;
    if (i % 14) c += t('G', QUALITES[i % 7], 1);
    for (let k = 8; k <= fin; k++) {
      const jour = Math.floor((k - 8) / 3);
      const un = jour < joursPointes && jour !== 4 && alea() < (habitue ? 0.8 : i % 3 === 1 ? 0.1 : 0);
      if (un) { n++; colonnes[k]++; }
      if (un || !nu) c += `<c r="${L(k)}${r}" s="${nu ? 3 : 2}"${un ? '><v>1</v></c>' : '/>'}`;
    }
    if (!nu) {
      c += r === 8 ? `<c r="${L(CT)}8" s="4"><f t="shared" ref="${L(CT)}8:${L(CT)}${Math.min(derniere, sansTotalApres)}" si="2">SUM(H8:${L(fin)}8)</f><v>${n}</v></c>`
        : `<c r="${L(CT)}${r}" s="4"><f t="shared" si="2"/><v>${n}</v></c>`;
      ligneTotaux += n;
    }
    lignes.push(`<row r="${r}"${nu ? '' : ` spans="1:${CT}" ht="15.5"`}>${c}</row>`);
  }
  const partage = (r, si, f) => {
    let s = '';
    for (let k = 8; k <= fin; k++) s += `<c r="${L(k)}${r}" s="4">${k === 8 ? `<f t="shared" ref="H${r}:${L(fin)}${r}" si="${si}">${f}</f>` : `<f t="shared" si="${si}"/>`}<v>${colonnes[k]}</v></c>`;
    return s;
  };
  let l6 = ['N°', 'NOMS ET POST-NOMS', 'SEXE', 'AGE', 'PROVENANCE', 'ID PATIENT', 'STATUT'].map((t, i) => `<c r="${L(i + 1)}6" s="5" t="s">${S(t)}</c>`).join('');
  let l7 = '';
  const fusions = [`A1:${L(fin)}3`, `A4:${L(fin)}4`, ...'ABCDEFG'.split('').map((c) => `${c}6:${c}7`)];
  for (let j = 0; j < jours; j++) {
    const c = 8 + j * 3;
    l6 += `<c r="${L(c)}6" s="6"><v>${premierJour + j}</v></c><c r="${L(c + 1)}6" s="6"/><c r="${L(c + 2)}6" s="6"/>`;
    l7 += [TITRES[Math.min(j, 2)], 'Diner', 'Souper'].map((t, k) => `<c r="${L(c + k)}7" s="5" t="s">${S(t)}</c>`).join('');
    fusions.push(`${L(c)}6:${L(c + 2)}6`);
  }
  l7 += `<c r="${L(CT)}7" s="5" t="s">${S('TOTAL')}</c>`;
  const tot = L(CT);
  const feuille = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><dimension ref="A1:${tot}${ligneTotal}"/><sheetViews><sheetView workbookViewId="0"><pane xSplit="6" ySplit="7" topLeftCell="G8" activePane="bottomRight" state="frozen"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="14.5"/><cols><col min="2" max="2" width="38" customWidth="1"/><col min="7" max="7" width="28" customWidth="1"/><col min="8" max="${fin}" width="10.9" customWidth="1"/><col min="${CT}" max="${CT}" width="14" customWidth="1"/></cols><sheetData><row r="1" ht="15.5"><c r="A1" s="5" t="s">${S('Fiche inventée pour les essais')}</c></row><row r="5" spans="1:${CT}">${partage(5, 0, `H${ligneTotal}`)}<c r="${tot}5" s="4"><f>SUM(${tot}8:${tot}200)</f><v>0</v></c></row><row r="6" spans="1:${CT}">${l6}</row><row r="7" spans="1:${CT}">${l7}</row>${lignes.join('')}<row r="${ligneTotal}">${partage(ligneTotal, 1, `SUM(H8:H${ligneTotal - 1})`)}<c r="${tot}${ligneTotal}" s="4"><f>SUM(${tot}8:${tot}${ligneTotal - 1})</f><v>${ligneTotaux}</v></c></row></sheetData><autoFilter ref="C1:C153"/><mergeCells count="${fusions.length}">${fusions.map((f) => `<mergeCell ref="${f}"/>`).join('')}</mergeCells><pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/><drawing r:id="rId1"/></worksheet>`;

  const O = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const P = 'http://schemas.openxmlformats.org/package/2006/relationships';
  const M = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const T = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const ct = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
  const ancre = (c) => `<xdr:twoCellAnchor><xdr:from><xdr:col>${c}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>0</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:to><xdr:col>${c + 1}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>2</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="${c + 2}" name="Logo ${c}"/><xdr:cNvPicPr/></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:twoCellAnchor>`;
  const xf = (b, h) => `<xf numFmtId="0" fontId="0" fillId="0" borderId="${b}" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="${h}"/></xf>`;
  const zip = new JSZip();
  const calc = Array.from({ length: jours * 3 }, (_, i) => `<c r="${L(8 + i)}5" i="2"/>`).join('');
  const fichiers = {
    '[Content_Types].xml': `${T}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/xl/workbook.xml" ContentType="${ct}.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${ct}.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="${ct}.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="${ct}.styles+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="${ct}.sharedStrings+xml"/><Override PartName="/xl/calcChain.xml" ContentType="${ct}.calcChain+xml"/><Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/></Types>`,
    '_rels/.rels': `${T}<Relationships xmlns="${P}"><Relationship Id="rId1" Type="${O}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `${T}<workbook xmlns="${M}" xmlns:r="${O}"><sheets><sheet name="SYNTHESE" sheetId="1" r:id="rId1"/><sheet name="PPL" sheetId="2" r:id="rId2"/></sheets><definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="1" hidden="1">PPL!$C$1:$C$153</definedName><definedName name="TotalGeneral">PPL!$${tot}$${ligneTotal}</definedName></definedNames></workbook>`,
    'xl/_rels/workbook.xml.rels': `${T}<Relationships xmlns="${P}"><Relationship Id="rId1" Type="${O}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${O}/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Type="${O}/styles" Target="styles.xml"/><Relationship Id="rId4" Type="${O}/sharedStrings" Target="sharedStrings.xml"/><Relationship Id="rId5" Type="${O}/calcChain" Target="calcChain.xml"/></Relationships>`,
    'xl/worksheets/sheet1.xml': `${T}<worksheet xmlns="${M}"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Autre feuille</t></is></c></row></sheetData></worksheet>`,
    'xl/worksheets/sheet2.xml': feuille,
    'xl/worksheets/_rels/sheet2.xml.rels': `${T}<Relationships xmlns="${P}"><Relationship Id="rId1" Type="${O}/drawing" Target="../drawings/drawing1.xml"/></Relationships>`,
    'xl/drawings/drawing1.xml': `${T}<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${O}">${ancre(1)}${ancre(CT - 1)}</xdr:wsDr>`,
    'xl/drawings/_rels/drawing1.xml.rels': `${T}<Relationships xmlns="${P}"><Relationship Id="rId1" Type="${O}/image" Target="../media/image1.png"/></Relationships>`,
    'xl/calcChain.xml': `${T}<calcChain xmlns="${M}">${calc}</calcChain>`,
    'xl/styles.xml': `${T}<styleSheet xmlns="${M}"><numFmts count="1"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/></numFmts><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFC000"/></patternFill></fill></fills><borders count="2"><border/><border><left style="thin"/><right style="thin"/><top style="thin"/><bottom style="thin"/></border></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="7"><xf xfId="0"/>${xf(1, 'left')}${xf(1, 'center')}${xf(0, 'center')}${xf(1, 'center')}<xf numFmtId="0" fontId="0" fillId="2" borderId="1" xfId="0" applyFill="1" applyBorder="1"/><xf numFmtId="164" fontId="0" fillId="2" borderId="1" xfId="0" applyNumberFormat="1" applyFill="1" applyBorder="1"/></cellXfs></styleSheet>`,
  };
  for (const [nom, contenu] of Object.entries(fichiers)) zip.file(nom, contenu);
  zip.file('xl/sharedStrings.xml', `${T}<sst xmlns="${M}">${ss.map((t) => `<si><t xml:space="preserve">${x(t)}</t></si>`).join('')}</sst>`);
  zip.file('xl/media/image1.png', 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', { base64: true });
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}
