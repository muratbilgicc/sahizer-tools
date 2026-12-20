'use strict';
// Sahizer Excel Stüdyosu — giriş korumalı statik sunucu.
// Bağımlılık yok: yalnızca Node.js (>= 22) yerleşik modülleri.
//
// Oturum, sunucu tarafında saklanmayan HMAC imzalı bir çerezdir; bu yüzden birden çok kopya
// (replica) aynı SESSION_SECRET ile çalıştığında oturum her kopyada geçerlidir.

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { createHmac, randomBytes, scryptSync, timingSafeEqual } = require('node:crypto');

const SESSION_SECONDS_DEFAULT = 8 * 60 * 60;
const MAX_BODY = 4096;
const MAX_DATA_BODY = 5 * 1024 * 1024; // öğretmen panosu verisi (JSON); gerçek dosya ~150 KB
const DATA_FILE = 'ogretmen-panosu.json';
const MAX_FILE_BODY = 15 * 1024 * 1024; // ana Excel dosyaları; tarayıcıdaki sınırla aynı
const SCRYPT = { N: 32768, r: 8, p: 1, keylen: 32 };
const LOCK_FAILS = 5;
const LOCK_WINDOW_MS = 15 * 60 * 1000;
// Kullanıcı adı: düz ad (ör. sahizer) veya e-posta (ör. sahizer@sahizer.com); küçük harf.
const USER_RE = /^(?=.{2,64}$)[a-z0-9._+-]+(?:@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,})?$/;

const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8' };
// Yalnızca bu adlar giriş yapmadan açılabilir.
const PUBLIC_FILES = new Set(['login.html', 'login.js', 'studio.css']);
// Kısa adresler.
// Ana sayfa Öğretmen Panosu'dur; YKS Ders Tablosu index.html ve /yks-tablosu adreslerindedir.
const ROUTES = { '/': 'ogretmen-panosu.html', '/yks-tablosu': 'index.html', '/sinif-netleri': 'sinif-netleri.html', '/ogretmen-panosu': 'ogretmen-panosu.html', '/login': 'login.html' };

const SECURITY_HEADERS = {
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
  'Cache-Control': 'private, no-store, max-age=0',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; " +
    "img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
};

// ---------- Yapılandırma ----------

class ConfigError extends Error {}

function parseUsers(raw) {
  const users = new Map();
  for (const entry of String(raw || '').split(/[\n,;]+/).map(s => s.trim()).filter(Boolean)) {
    const i = entry.indexOf(':');
    const name = entry.slice(0, i).trim().toLowerCase();
    const hash = entry.slice(i + 1).trim();
    if (i < 1 || !USER_RE.test(name)) throw new ConfigError(`AUTH_USERS: geçersiz kullanıcı adı “${entry.slice(0, Math.max(i, 0))}”.`);
    if (!parseHash(hash)) throw new ConfigError(`AUTH_USERS: “${name}” için parola özeti geçersiz. server/kullanici-ekle.js ile üret.`);
    if (users.has(name)) throw new ConfigError(`AUTH_USERS: “${name}” iki kez tanımlı.`);
    users.set(name, hash);
  }
  return users;
}

function loadConfig(env = process.env) {
  const problems = [];
  const secret = env.SESSION_SECRET ? Buffer.from(env.SESSION_SECRET, 'base64url') : null;
  if (!secret || secret.length < 32) problems.push('SESSION_SECRET en az 32 baytlık base64url değer olmalı (node server/kullanici-ekle.js --gizli-anahtar).');
  let users = new Map();
  try { users = parseUsers(env.AUTH_USERS); } catch (e) { problems.push(e.message); }
  if (!users.size && !problems.some(p => p.startsWith('AUTH_USERS'))) problems.push('AUTH_USERS boş: en az bir kullanıcı tanımla (node server/kullanici-ekle.js <kullanıcı>).');
  const sessionSeconds = Number(env.SESSION_HOURS || 8) * 3600;
  if (!Number.isFinite(sessionSeconds) || sessionSeconds < 900 || sessionSeconds > 7 * 86400) problems.push('SESSION_HOURS 0,25 ile 168 arasında olmalı.');
  if (problems.length) throw new ConfigError('Uygulama başlatılamadı:\n - ' + problems.join('\n - '));
  const secure = env.COOKIE_SECURE !== 'false';
  return {
    secret, users, sessionSeconds: sessionSeconds || SESSION_SECONDS_DEFAULT, secure,
    cookieName: secure ? '__Host-sahizer_oturum' : 'sahizer_oturum',
    trustProxy: env.TRUST_PROXY === 'true' || env.TRUST_PROXY === '1',
    publicDir: path.resolve(env.PUBLIC_DIR || path.join(__dirname, '..')),
    // Öğretmen panosu verisinin kalıcı klasörü (Coolify'da Persistent Storage). Boşsa sunucuda saklanmaz.
    dataDir: env.DATA_DIR ? path.resolve(env.DATA_DIR) : null,
    port: Number(env.PORT || 8080),
  };
}

// ---------- Parola ----------

function parseHash(value) {
  const m = /^scrypt\.(\d+)\.(\d+)\.(\d+)\.([A-Za-z0-9_-]{16,})\.([A-Za-z0-9_-]{40,})$/.exec(String(value || ''));
  if (!m) return null;
  const [N, r, p] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (N < 16384 || N > 1048576 || (N & (N - 1)) !== 0 || r < 8 || r > 32 || p < 1 || p > 4) return null;
  const hash = Buffer.from(m[5], 'base64url');
  return hash.length >= 32 ? { N, r, p, salt: Buffer.from(m[4], 'base64url'), hash } : null;
}

function hashPassword(password, params = SCRYPT) {
  const salt = randomBytes(16);
  const hash = scryptSync(password.normalize('NFC'), salt, params.keylen, { N: params.N, r: params.r, p: params.p, maxmem: 256 * params.N * params.r });
  // Nokta ayırıcı: Coolify/Docker Compose ortam değişkenlerinde $ yorumlanır, nokta güvenlidir.
  return `scrypt.${params.N}.${params.r}.${params.p}.${salt.toString('base64url')}.${hash.toString('base64url')}`;
}

// Bilinmeyen kullanıcıda da aynı süre harcansın diye sahte özet.
const DUMMY_HASH = hashPassword(randomBytes(12).toString('hex'));

function verifyPassword(password, stored) {
  const h = parseHash(stored || DUMMY_HASH);
  const derived = scryptSync(String(password).normalize('NFC'), h.salt, h.hash.length, { N: h.N, r: h.r, p: h.p, maxmem: 256 * h.N * h.r });
  return Boolean(stored) && timingSafeEqual(derived, h.hash);
}

// ---------- Oturum çerezi ----------
// Biçim: v1.<kullanıcı base64url>.<bitiş unix sn>.<rastgele>.<HMAC-SHA256>

function sign(config, payload) { return createHmac('sha256', config.secret).update(payload).digest('base64url'); }

function createSession(config, user, now = Date.now()) {
  const expiry = Math.floor(now / 1000) + config.sessionSeconds;
  const payload = ['v1', Buffer.from(user).toString('base64url'), expiry, randomBytes(12).toString('base64url')].join('.');
  return payload + '.' + sign(config, payload);
}

function readSession(config, token, now = Date.now()) {
  const parts = String(token || '').split('.');
  if (parts.length !== 5 || parts[0] !== 'v1' || !/^\d{9,11}$/.test(parts[2])) return null;
  const payload = parts.slice(0, 4).join('.');
  const expected = Buffer.from(sign(config, payload));
  const given = Buffer.from(parts[4]);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  const expiry = Number(parts[2]);
  const nowS = Math.floor(now / 1000);
  if (expiry <= nowS || expiry > nowS + config.sessionSeconds) return null;
  const user = Buffer.from(parts[1], 'base64url').toString();
  // Ortamdan çıkarılan kullanıcının oturumu da geçersiz olur.
  if (!config.users.has(user)) return null;
  return { user, expiry };
}

function cookieHeader(config, value, maxAge) {
  return `${config.cookieName}=${value}; Max-Age=${maxAge}; Path=/; HttpOnly; SameSite=Lax${config.secure ? '; Secure' : ''}`;
}

function getCookie(req, name) {
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
}

// ---------- Kaba kuvvet koruması (kopya başına bellek içi) ----------

function createLimiter() {
  const fails = new Map();
  const key = (ip, user) => ip + '|' + user;
  const prune = now => { for (const [k, v] of fails) if (now - v.first > LOCK_WINDOW_MS) fails.delete(k); };
  return {
    blocked(ip, user, now = Date.now()) {
      prune(now);
      const ipFails = [...fails].filter(([k]) => k.startsWith(ip + '|')).reduce((n, [, v]) => n + v.count, 0);
      const entry = fails.get(key(ip, user));
      // Okulda herkes aynı dış IP'yi paylaşabilir; IP geneli eşik bu yüzden yüksek tutulur.
      return (entry && entry.count >= LOCK_FAILS) || ipFails >= LOCK_FAILS * 10;
    },
    fail(ip, user, now = Date.now()) {
      const k = key(ip, user);
      const entry = fails.get(k);
      if (entry) entry.count++; else fails.set(k, { count: 1, first: now });
    },
    reset(ip, user) { fails.delete(key(ip, user)); },
  };
}

// ---------- İstek işleme ----------

function loadFiles(dir) {
  const files = new Map();
  for (const name of fs.readdirSync(dir)) {
    if (!/^[a-z0-9-]+(\.min)?\.(html|css|js)$/.test(name)) continue;
    files.set(name, fs.readFileSync(path.join(dir, name)));
  }
  if (!files.has('login.html')) throw new ConfigError(`login.html bulunamadı: ${dir}`);
  return files;
}

function log(event, fields) {
  process.stdout.write(JSON.stringify({ zaman: new Date().toISOString(), olay: event, ...fields }) + '\n');
}

function clientIp(config, req) {
  if (config.trustProxy) {
    const forwarded = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    if (forwarded) return forwarded;
  }
  return req.socket.remoteAddress || 'bilinmiyor';
}

function sameOrigin(config, req) {
  const ok = checkOrigin(config, req);
  if (!ok) log('istek_reddedildi', { origin: req.headers.origin || null, host: req.headers.host || null, site: req.headers['sec-fetch-site'] || null });
  return ok;
}
function checkOrigin(config, req) {
  // Güncel tarayıcılar Sec-Fetch-Site gönderir ve sayfa betiği bunu değiştiremez; en güvenilir işaret odur.
  // (Referrer-Policy nedeniyle Origin "null" gelebilir.)
  const site = req.headers['sec-fetch-site'];
  if (site) return site === 'same-origin';
  const origin = req.headers.origin;
  if (!origin) return true;
  if (origin === 'null') return false;
  try {
    const host = config.trustProxy && req.headers['x-forwarded-host'] ? String(req.headers['x-forwarded-host']).split(',')[0].trim() : req.headers.host;
    return new URL(origin).host.toLowerCase() === String(host || '').toLowerCase();
  } catch { return false; }
}

function safeNext(value) {
  const v = String(value || '');
  return /^\/(?:[a-z0-9-]+(?:\.html)?)?(?:\?[\w=&%.-]*)?$/i.test(v) && !v.startsWith('//') && !v.startsWith('/login') ? v : '/';
}

function readBuffer(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', chunk => {
      size += chunk.length;
      if (size > limit) { reject(Object.assign(new Error('büyük'), { status: 413 })); req.destroy(); return; }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function readBody(req, limit = MAX_BODY) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', chunk => {
      size += chunk.length;
      if (size > limit) { reject(Object.assign(new Error('büyük'), { status: 413 })); req.destroy(); return; }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function createApp(config) {
  const files = loadFiles(config.publicDir);
  const limiter = createLimiter();

  function send(res, status, body, headers = {}) {
    res.writeHead(status, { ...SECURITY_HEADERS, ...headers });
    res.end(body);
  }
  const redirect = (res, location, cookie) => send(res, 303, '', { Location: location, ...(cookie ? { 'Set-Cookie': cookie } : {}) });
  const json = (res, status, data, headers) => send(res, status, JSON.stringify(data), { 'Content-Type': 'application/json; charset=utf-8', ...headers });

  async function login(req, res) {
    const ip = clientIp(config, req);
    if (!sameOrigin(config, req)) return send(res, 403, 'Yasak');
    if (!String(req.headers['content-type'] || '').startsWith('application/x-www-form-urlencoded')) return redirect(res, '/login?hata=1');
    const form = new URLSearchParams(await readBody(req));
    const user = String(form.get('kullanici') || '').trim().toLowerCase().slice(0, 64);
    const password = String(form.get('parola') || '');
    const next = safeNext(form.get('sonraki'));
    const back = `/login?${new URLSearchParams({ hata: '1', ...(next !== '/' ? { sonraki: next } : {}) })}`;
    if (!user || !password || password.length > 256) return redirect(res, back);
    if (limiter.blocked(ip, user)) {
      log('giris_engellendi', { kullanici: user, ip });
      return redirect(res, back.replace('hata=1', 'hata=kilit'));
    }
    if (!verifyPassword(password, config.users.get(user))) {
      limiter.fail(ip, user);
      log('giris_basarisiz', { kullanici: user, ip });
      return redirect(res, back);
    }
    limiter.reset(ip, user);
    log('giris_basarili', { kullanici: user, ip });
    return redirect(res, next, cookieHeader(config, createSession(config, user), config.sessionSeconds));
  }

  // ---------- Ortak veri (yalnızca giriş yapanlar) ----------
  // Excel dosyaları tarayıcıda işlenir. Sunucu şunları saklar (DATA_DIR, kalıcı depolama):
  //  - pano/      Öğretmen panosunun çıkarılmış verisi (JSON), son KEEP sürüm
  //  - dosyalar/  Son ana dosyalar: takip (Sınıf Ders Netleri) ve yks (YKS Ders Tablosu), son KEEP sürüm
  //  - ayarlar.json  Panonun soru sayıları
  const KEEP = 10;
  const FILE_KINDS = { takip: 'Sınıf Ders Netleri', yks: 'YKS Ders Tablosu' };
  const noStore = { 'Cache-Control': 'no-store' };

  async function writeAtomic(file, body) {
    await fs.promises.mkdir(path.dirname(file), { recursive: true });
    const tmp = path.join(path.dirname(file), `.${path.basename(file)}.${process.pid}.${randomBytes(4).toString('hex')}`);
    await fs.promises.writeFile(tmp, body, { mode: 0o600 });
    await fs.promises.rename(tmp, file); // aynı klasörde rename atomiktir: okuyan yarım dosya görmez
  }
  async function readOrNull(file) {
    try { return await fs.promises.readFile(file); } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
  }
  // Sürüm klasörü: <id>.meta.json + <id>.<uzantı>; id zamana göre sıralanır.
  // Kimlik milisaniyeli ve tekdüze artandır: aynı anda gelen iki kayıt da doğru sıralanır.
  let lastStamp = 0;
  const newId = () => {
    lastStamp = Math.max(Date.now(), lastStamp + 1);
    return new Date(lastStamp).toISOString().replace(/[-:.]/g, '').replace('T', '-').slice(0, 18) + '-' + randomBytes(3).toString('hex');
  };
  const ID_RE = /^\d{8}-\d{9}-[0-9a-f]{6}$/;
  async function addVersion(dir, ext, body, meta) {
    const id = newId();
    await writeAtomic(path.join(dir, `${id}.${ext}`), body);
    await writeAtomic(path.join(dir, `${id}.meta.json`), JSON.stringify({ id, ...meta }));
    const ids = (await listVersions(dir)).map(v => v.id);
    for (const old of ids.slice(KEEP)) {
      for (const f of [`${old}.${ext}`, `${old}.meta.json`]) await fs.promises.rm(path.join(dir, f), { force: true });
    }
    return id;
  }
  async function listVersions(dir) {
    let names;
    try { names = await fs.promises.readdir(dir); } catch (e) { if (e.code === 'ENOENT') return []; throw e; }
    const metas = [];
    for (const n of names.filter(n => n.endsWith('.meta.json')).sort().reverse()) {
      try { metas.push(JSON.parse(await fs.promises.readFile(path.join(dir, n), 'utf8'))); } catch { /* bozuk kayıt atlanır */ }
    }
    return metas;
  }
  async function jsonBody(req, limit) {
    if (!String(req.headers['content-type'] || '').startsWith('application/json')) throw Object.assign(new Error('JSON bekleniyor.'), { status: 415 });
    try { return JSON.parse(await readBody(req, limit)); } catch (e) {
      if (e.status) throw e;
      throw Object.assign(new Error('Veri okunamadı.'), { status: 400 });
    }
  }

  function validDataset(d) {
    return d && typeof d === 'object' && d.version === 1 && typeof d.source === 'string' && d.source.length <= 300 &&
      d.sheets && typeof d.sheets === 'object' && !Array.isArray(d.sheets) &&
      Array.isArray(d.assignments) && d.assignments.length > 0 && d.assignments.length <= 20000 &&
      d.assignments.every(a => a && typeof a.teacher === 'string' && typeof a.cls === 'string' && typeof a.sheet === 'string');
  }

  async function panelData(req, res, session, sub) {
    const dir = path.join(config.dataDir, 'pano');
    const current = path.join(config.dataDir, DATA_FILE);
    if (sub === '/surumler') {
      if (req.method !== 'GET') return send(res, 405, '', { Allow: 'GET' });
      return json(res, 200, { surumler: await listVersions(dir) }, noStore);
    }
    if (sub === '/geri-al') {
      if (req.method !== 'POST') return send(res, 405, '', { Allow: 'POST' });
      if (!sameOrigin(config, req)) return send(res, 403, 'Yasak');
      const { id } = await jsonBody(req, MAX_BODY);
      if (!ID_RE.test(String(id))) return json(res, 400, { hata: 'Geçersiz sürüm.' });
      const body = await readOrNull(path.join(dir, `${id}.json`));
      if (!body) return json(res, 404, { hata: 'Sürüm bulunamadı.' });
      await writeAtomic(current, body);
      log('pano_verisi_geri_alindi', { kullanici: session.user, surum: id, ip: clientIp(config, req) });
      return json(res, 200, { geriAlindi: true, id }, noStore);
    }
    if (sub) return json(res, 404, { hata: 'Bulunamadı' });
    if (req.method === 'GET' || req.method === 'HEAD') {
      const body = await readOrNull(current);
      if (!body) return json(res, 404, { hata: 'Henüz veri yüklenmedi.' }, noStore);
      res.writeHead(200, { ...SECURITY_HEADERS, ...noStore, 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': body.length });
      return res.end(req.method === 'HEAD' ? undefined : body);
    }
    if (req.method !== 'PUT') return send(res, 405, '', { Allow: 'GET, HEAD, PUT' });
    if (!sameOrigin(config, req)) return send(res, 403, 'Yasak');
    const data = await jsonBody(req, MAX_DATA_BODY);
    if (!validDataset(data)) return json(res, 400, { hata: 'Veri biçimi beklenen gibi değil.' });
    data.savedBy = session.user;
    data.savedAt = new Date().toISOString();
    const body = JSON.stringify(data);
    await writeAtomic(current, body);
    const trials = new Set();
    for (const sheet of Object.values(data.sheets)) for (const cls of Object.values(sheet.classes || {})) for (const col of Object.values(cls)) for (const t of Object.keys(col)) trials.add(Number(t));
    const id = await addVersion(dir, 'json', body, {
      kaynak: data.source, kaydeden: session.user, zaman: data.savedAt,
      ogretmen: new Set(data.assignments.map(a => a.teacher)).size, denemeler: Array.from(trials).filter(Number.isFinite).sort((a, b) => a - b),
    });
    log('pano_verisi_kaydedildi', { kullanici: session.user, kaynak: data.source, bayt: body.length, surum: id, ip: clientIp(config, req) });
    return json(res, 200, { kaydedildi: true, savedAt: data.savedAt, id }, noStore);
  }

  async function storedFiles(req, res, session, kind) {
    if (!kind) {
      if (req.method !== 'GET') return send(res, 405, '', { Allow: 'GET' });
      const out = {};
      for (const k of Object.keys(FILE_KINDS)) out[k] = (await listVersions(path.join(config.dataDir, 'dosyalar', k)))[0] || null;
      return json(res, 200, out, noStore);
    }
    if (!FILE_KINDS[kind]) return json(res, 404, { hata: 'Bulunamadı' });
    const dir = path.join(config.dataDir, 'dosyalar', kind);
    if (req.method === 'GET') {
      const meta = (await listVersions(dir))[0];
      const body = meta && await readOrNull(path.join(dir, `${meta.id}.xlsx`));
      if (!body) return json(res, 404, { hata: 'Kayıtlı dosya yok.' }, noStore);
      res.writeHead(200, {
        ...SECURITY_HEADERS, ...noStore,
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="dosya.xlsx"; filename*=UTF-8''${encodeURIComponent(meta.ad)}`,
        'X-Dosya-Adi': encodeURIComponent(meta.ad), 'X-Kaydedilme': meta.zaman, 'Content-Length': body.length,
      });
      return res.end(body);
    }
    if (req.method !== 'PUT') return send(res, 405, '', { Allow: 'GET, PUT' });
    if (!sameOrigin(config, req)) return send(res, 403, 'Yasak');
    let name;
    try { name = decodeURIComponent(String(req.headers['x-dosya-adi'] || '')).replace(/[\\/\u0000-\u001f]/g, '').trim(); } catch { name = ''; }
    if (!/\.xlsx$/i.test(name) || name.length > 200) return json(res, 400, { hata: 'Dosya adı .xlsx ile bitmeli.' });
    const body = await readBuffer(req, MAX_FILE_BODY);
    if (body.length < 100 || body.readUInt32LE(0) !== 0x04034b50) return json(res, 400, { hata: 'Geçerli bir Excel (.xlsx) dosyası değil.' });
    const zaman = new Date().toISOString();
    const id = await addVersion(dir, 'xlsx', body, { ad: name, boyut: body.length, kaydeden: session.user, zaman });
    log('dosya_kaydedildi', { kullanici: session.user, tur: kind, ad: name, bayt: body.length, surum: id, ip: clientIp(config, req) });
    return json(res, 200, { kaydedildi: true, id, ad: name, zaman }, noStore);
  }

  async function settings(req, res, session) {
    const file = path.join(config.dataDir, 'ayarlar.json');
    if (req.method === 'GET') {
      const body = await readOrNull(file);
      return json(res, 200, body ? JSON.parse(body) : { sorular: {} }, noStore);
    }
    if (req.method !== 'PUT') return send(res, 405, '', { Allow: 'GET, PUT' });
    if (!sameOrigin(config, req)) return send(res, 403, 'Yasak');
    const data = await jsonBody(req, 16 * 1024);
    const sorular = {};
    for (const [k, v] of Object.entries(data?.sorular || {})) {
      if (Object.keys(sorular).length >= 200) break;
      if (/^[\p{L}\p{N}.:|_ -]{1,60}$/u.test(k) && Number.isInteger(v) && v >= 1 && v <= 200) sorular[k] = v;
    }
    const out = { sorular, kaydeden: session.user, zaman: new Date().toISOString() };
    await writeAtomic(file, JSON.stringify(out));
    log('ayarlar_kaydedildi', { kullanici: session.user, ip: clientIp(config, req) });
    return json(res, 200, out, noStore);
  }

  return async function handle(req, res) {
    try {
      const url = new URL(req.url, 'http://yerel');
      const route = url.pathname;
      const session = readSession(config, getCookie(req, config.cookieName));
      // Kayan oturum: süresinin yarısı geçmiş geçerli oturum, her istekte yeniden imzalanır.
      // Böylece kullanılan sayfa çalışırken oturum kapanmaz; 8 saat hiç istek gelmezse kapanır.
      if (session && route !== '/api/logout' && session.expiry * 1000 - Date.now() < config.sessionSeconds * 500) {
        res.setHeader('Set-Cookie', cookieHeader(config, createSession(config, session.user), config.sessionSeconds));
        session.expiry = Math.floor(Date.now() / 1000) + config.sessionSeconds;
      }

      if (route === '/healthz') return send(res, 200, 'ok\n', { 'Content-Type': 'text/plain; charset=utf-8' });

      if (route === '/api/login') {
        if (req.method !== 'POST') return send(res, 405, '', { Allow: 'POST' });
        return await login(req, res);
      }
      if (route === '/api/logout') {
        if (req.method !== 'POST') return send(res, 405, '', { Allow: 'POST' });
        if (!sameOrigin(config, req)) return send(res, 403, 'Yasak');
        if (session) log('cikis', { kullanici: session.user, ip: clientIp(config, req) });
        return redirect(res, '/login?cikis=1', cookieHeader(config, '', 0));
      }
      if (route === '/api/me') {
        if (!session) return json(res, 401, { girisYapildi: false });
        return json(res, 200, { girisYapildi: true, kullanici: session.user, bitis: new Date(session.expiry * 1000).toISOString() });
      }
      const apiData = /^\/api\/(pano-verisi|dosyalar|ayarlar)(\/[a-z-]+)?$/.exec(route);
      if (apiData) {
        if (!session) return json(res, 401, { hata: 'Giriş gerekli' });
        if (!config.dataDir) return json(res, 503, { hata: 'Sunucuda veri saklama kapalı (DATA_DIR tanımlı değil).' });
        if (apiData[1] === 'pano-verisi') return await panelData(req, res, session, apiData[2] || '');
        if (apiData[1] === 'dosyalar') return await storedFiles(req, res, session, (apiData[2] || '').slice(1));
        if (!apiData[2]) return await settings(req, res, session);
      }

      if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, '', { Allow: 'GET, HEAD' });
      const name = ROUTES[route] || route.slice(1);
      const body = files.get(name);
      if (!body) return send(res, 404, 'Bulunamadı', { 'Content-Type': 'text/plain; charset=utf-8' });

      if (name === 'login.html' && session) return redirect(res, safeNext(url.searchParams.get('sonraki')));
      if (!PUBLIC_FILES.has(name) && !session) {
        if (name.endsWith('.html')) return redirect(res, '/login' + (route !== '/' ? '?sonraki=' + encodeURIComponent(route + url.search) : ''));
        return send(res, 401, 'Giriş gerekli', { 'Content-Type': 'text/plain; charset=utf-8' });
      }
      const headers = { 'Content-Type': TYPES[path.extname(name)], 'Content-Length': body.length };
      res.writeHead(200, { ...SECURITY_HEADERS, ...headers });
      return res.end(req.method === 'HEAD' ? undefined : body);
    } catch (error) {
      if (error.status === 413) return send(res, 413, 'İstek çok büyük');
      if (error.status === 400 || error.status === 415) return json(res, error.status, { hata: error.message });
      log('sunucu_hatasi', { hata: error.name, mesaj: error.message });
      if (!res.headersSent) send(res, 500, 'Sunucu hatası');
    }
  };
}

function start(env = process.env) {
  const config = loadConfig(env);
  const server = http.createServer(createApp(config));
  server.headersTimeout = 15000;
  server.requestTimeout = 30000;
  let veri = 'kapali';
  if (config.dataDir) {
    try { fs.mkdirSync(config.dataDir, { recursive: true }); fs.accessSync(config.dataDir, fs.constants.W_OK); veri = 'yazilabilir'; }
    catch (e) { veri = 'yazilamiyor'; log('veri_klasoru_hatasi', { klasor: config.dataDir, hata: e.code }); }
  }
  server.listen(config.port, () => log('sunucu_basladi', { port: config.port, kullaniciSayisi: config.users.size, guvenliCerez: config.secure, veriKlasoru: veri }));
  const stop = () => server.close(() => process.exit(0));
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
  return server;
}

if (require.main === module) {
  try { start(); } catch (error) {
    process.stderr.write((error instanceof ConfigError ? error.message : error.stack) + '\n');
    process.exit(1);
  }
}

module.exports = { MAX_DATA_BODY, USER_RE, loadConfig, createApp, hashPassword, verifyPassword, createSession, readSession, safeNext, ConfigError };
