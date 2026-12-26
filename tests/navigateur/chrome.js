// Petit pilote de Chrome, sans rien installer : vrais clics, vraie frappe, vrais fichiers.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const CHROME = [process.env.CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((c) => c && existsSync(c));
export const pause = (ms) => new Promise((r) => setTimeout(r, ms));

export async function ouvrirChrome(profil, telechargements, page = 'about:blank') {
  mkdirSync(profil, { recursive: true });
  mkdirSync(telechargements, { recursive: true });
  const portFichier = join(profil, 'DevToolsActivePort');
  rmSync(portFichier, { force: true });
  const proc = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profil}`, '--no-first-run', '--no-default-browser-check', '--lang=fr', '--disable-extensions', '--disable-background-networking', '--disable-sync', '--disable-gpu', '--renderer-process-limit=1', '--host-resolver-rules=MAP telephone.test 127.0.0.1', page], { stdio: 'ignore' });
  for (let i = 0; i < 100 && !existsSync(portFichier); i++) await pause(100);
  await pause(100);
  const [port, chemin] = readFileSync(portFichier, 'utf8').trim().split('\n');
  const ws = new WebSocket(`ws://127.0.0.1:${port}${chemin}`);
  ws.onclose = () => { for (const { non } of attente.values()) non(new Error('Chrome fermé')); };
  await new Promise((ok, non) => { ws.onopen = ok; ws.onerror = non; });
  let n = 0;
  const attente = new Map();
  const erreurs = [];
  const ecoutes = [];
  const evenement = (method) => new Promise((ok, non) => { const t = setTimeout(() => non(new Error(`Chrome : ${method} jamais arrivé`)), 20000); ecoutes.push({ method, ok: (x) => { clearTimeout(t); ok(x); } }); });
  ws.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (m.method === 'Inspector.targetCrashed') { console.log('✖ Chrome a planté (mémoire ?)'); process.exit(3); }
    if (m.id) { const { ok, non } = attente.get(m.id); attente.delete(m.id); if (m.error) non(new Error(m.error.message)); else ok(m.result); return; }
    if (m.method === 'Runtime.exceptionThrown') erreurs.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') erreurs.push(`${m.params.entry.text} ${m.params.entry.url ?? ''}`);
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') erreurs.push(m.params.args.map((a) => a.description ?? a.value).join(' '));
    for (const e of [...ecoutes]) if (e.method === m.method) { ecoutes.splice(ecoutes.indexOf(e), 1); e.ok(m.params); }
  };
  const envoyer = (method, params = {}, sessionId) => new Promise((ok, non) => { const t = setTimeout(() => non(new Error(`Chrome ne répond plus : ${method} ${JSON.stringify(params).slice(0, 200)}`)), 15000); attente.set(++n, { ok: (r) => { clearTimeout(t); ok(r); }, non: (e) => { clearTimeout(t); non(e); } }); ws.send(JSON.stringify({ id: n, method, params, sessionId })); });
  const { targetInfos } = await envoyer('Target.getTargets');
  const { sessionId } = await envoyer('Target.attachToTarget', { targetId: targetInfos.find((t) => t.type === 'page').targetId, flatten: true });
  const S = (m, p) => envoyer(m, p, sessionId);
  await Promise.all(['Page', 'Runtime', 'Log', 'DOM', 'Inspector'].map((d) => S(`${d}.enable`)));
  // Note l'heure du dernier changement à l'écran : l'appli ignore un appui trop rapproché.
  await S('Page.addScriptToEvaluateOnNewDocument', { source: "{ const vrai = Date; const debut = vrai.now(); let voulu = '2026-12-23T10:00:00'; try { voulu = localStorage.getItem('essai-date') ?? voulu; } catch { /* page vide */ } const ecart = new vrai(voulu).getTime() - debut; window.Date = class extends vrai { constructor(...a) { if (a.length) super(...a); else super(vrai.now() + ecart); } static now() { return vrai.now() + ecart; } }; } window.__vu = 0; new MutationObserver((l) => { if (l.some((m) => m.target.id === 'ecran' || m.target.className === 'compteur')) window.__vu = performance.now(); }).observe(document, { childList: true, subtree: true });" });
  await envoyer('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: telechargements, eventsEnabled: true });

  const js = async (expression) => {
    const r = await S('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  const jusqua = async (expression, quoi = expression) => {
    for (let i = 0; i < 100; i++) { if (await js(`!!(${expression})`).catch(() => false)) return; await pause(50); }
    throw new Error(`Attendu et jamais vu : ${quoi}\nÉcran : ${(await js('document.body.innerText')).slice(0, 400)}`);
  };
  // Cherche un élément par son texte (ou un sélecteur « css: »), vérifie qu'on peut vraiment le toucher.
  const trouver = (quoi) => `(() => { const q = ${JSON.stringify(quoi)};
    const e = q.startsWith('css:') ? document.querySelector(q.slice(4)) : [...document.querySelectorAll('button,summary,label')].filter((b) => b.offsetParent).find((b) => b.innerText.replace(/\\s+/g,' ').trim().startsWith(q) || b.querySelector('.nom')?.textContent === q);
    return e && !e.disabled ? e : null; })()`;
  const toucher = async (quoi, { fois = 1 } = {}) => {
    await jusqua(trouver(quoi), `bouton « ${quoi} »`);
    await jusqua('performance.now() - window.__vu > 420', 'écran stable');
    const p = await js(`(() => { const e = ${trouver(quoi)}; e.scrollIntoView({ block: 'nearest' }); const r = e.getBoundingClientRect(); const x = r.x + r.width / 2, y = r.y + r.height / 2; const v = document.elementFromPoint(x, y); return { x, y, ok: !!v && (e.contains(v) || v.contains(e)) }; })()`);
    if (!p.ok) throw new Error(`« ${quoi} » est caché par autre chose`);
    for (let i = 0; i < fois; i++) for (const type of ['mousePressed', 'mouseReleased']) await S('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: 'left', clickCount: 1 });
    await pause(60);
  };
  return {
    js, jusqua, toucher, S, erreurs, pause,
    aller: async (url) => { const p = evenement('Page.loadEventFired'); await S('Page.navigate', { url }); await p; await jusqua("document.querySelector('#ecran').children.length", 'appli affichée'); },
    recharger: async () => { const p = evenement('Page.loadEventFired'); await S('Page.reload'); await p; await jusqua("document.querySelector('#ecran').children.length", 'appli affichée'); },
    taper: async (t) => { const debut = t.slice(0, -4); if (debut) await S('Input.insertText', { text: debut }); for (const c of t.slice(-4)) await S('Input.insertText', { text: c }); await pause(40); },
    touche: async (key, code) => { for (const type of ['keyDown', 'keyUp']) await S('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode: code, text: key === 'Enter' && type === 'keyDown' ? '\r' : undefined }); await pause(60); },
    texte: () => js('document.body.innerText'),
    taille: (width, height) => S('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: true }),
    photo: async (chemin) => { await pause(120); writeFileSync(chemin, Buffer.from((await S('Page.captureScreenshot', { format: 'png' })).data, 'base64')); },
    choisir: async (quoi, fichier) => {
      await S('Page.setInterceptFileChooserDialog', { enabled: true });
      const p = evenement('Page.fileChooserOpened');
      await toucher(quoi);
      const { backendNodeId } = await p;
      await S('DOM.setFileInputFiles', { files: [fichier], backendNodeId });
      await pause(200);
    },
    /** Arrêt brutal, comme un téléphone qui s'éteint. */
    tuer: async () => { const f = new Promise((r) => proc.once('exit', r)); if (process.platform === 'win32') spawn('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { stdio: 'ignore' }); else proc.kill('SIGKILL'); await f; await pause(500); },
  };
}
