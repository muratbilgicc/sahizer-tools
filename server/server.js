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
const SCRYPT = { N: 32768, r: 8, p: 1, keylen: 32 };
const LOCK_FAILS = 5;
const LOCK_WINDOW_MS = 15 * 60 * 1000;
// Kullanıcı adı: düz ad (ör. sahizer) veya e-posta (ör. sahizer@sahizer.com); küçük harf.
const USER_RE = /^(?=.{2,64}$)[a-z0-9._+-]+(?:@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,})?$/;

const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8' };
// Yalnızca bu adlar giriş yapmadan açılabilir.
const PUBLIC_FILES = new Set(['login.html', 'studio.css']);
// Kısa adresler.
const ROUTES = { '/': 'index.html', '/sinif-netleri': 'sinif-netleri.html', '/ogretmen-panosu': 'ogretmen-panosu.html', '/login': 'login.html' };

const SECURITY_HEADERS = {
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
  'Cache-Control': 'private, no-store, max-age=0',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Content-Security-Policy': "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; " +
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

  // ---------- Öğretmen panosu verisi ----------
  // Excel tarayıcıda okunur; sunucuya yalnızca çıkarılan netler ve öğretmen eşleşmeleri (JSON) gelir.
  function validDataset(d) {
    return d && typeof d === 'object' && d.version === 1 && typeof d.source === 'string' && d.source.length <= 300 &&
      d.sheets && typeof d.sheets === 'object' && !Array.isArray(d.sheets) &&
      Array.isArray(d.assignments) && d.assignments.length > 0 && d.assignments.length <= 20000 &&
      d.assignments.every(a => a && typeof a.teacher === 'string' && typeof a.cls === 'string' && typeof a.sheet === 'string');
  }
  async function panelData(req, res, session) {
    if (!config.dataDir) return json(res, 503, { hata: 'Sunucuda veri saklama kapalı (DATA_DIR tanımlı değil).' });
    const file = path.join(config.dataDir, DATA_FILE);
    const noStore = { 'Cache-Control': 'no-store' };
    if (req.method === 'GET' || req.method === 'HEAD') {
      let body;
      try { body = await fs.promises.readFile(file); } catch (e) {
        if (e.code === 'ENOENT') return json(res, 404, { hata: 'Henüz veri yüklenmedi.' }, noStore);
        throw e;
      }
      res.writeHead(200, { ...SECURITY_HEADERS, ...noStore, 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': body.length });
      return res.end(req.method === 'HEAD' ? undefined : body);
    }
    if (req.method !== 'PUT') return send(res, 405, '', { Allow: 'GET, HEAD, PUT' });
    if (!sameOrigin(config, req)) return send(res, 403, 'Yasak');
    if (!String(req.headers['content-type'] || '').startsWith('application/json')) return json(res, 415, { hata: 'JSON bekleniyor.' });
    let data;
    try { data = JSON.parse(await readBody(req, MAX_DATA_BODY)); } catch (e) {
      if (e.status === 413) throw e;
      return json(res, 400, { hata: 'Veri okunamadı.' });
    }
    if (!validDataset(data)) return json(res, 400, { hata: 'Veri biçimi beklenen gibi değil.' });
    data.savedBy = session.user;
    data.savedAt = new Date().toISOString();
    const body = JSON.stringify(data);
    await fs.promises.mkdir(config.dataDir, { recursive: true });
    const tmp = path.join(config.dataDir, `.${DATA_FILE}.${process.pid}.${randomBytes(4).toString('hex')}`);
    await fs.promises.writeFile(tmp, body, { mode: 0o600 });
    await fs.promises.rename(tmp, file); // aynı klasörde rename atomiktir: okuyan yarım dosya görmez
    log('pano_verisi_kaydedildi', { kullanici: session.user, kaynak: data.source, bayt: body.length, ip: clientIp(config, req) });
    return json(res, 200, { kaydedildi: true, savedAt: data.savedAt }, noStore);
  }

  return async function handle(req, res) {
    try {
      const url = new URL(req.url, 'http://yerel');
      const route = url.pathname;
      const session = readSession(config, getCookie(req, config.cookieName));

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
      if (route === '/api/pano-verisi') {
        if (!session) return json(res, 401, { hata: 'Giriş gerekli' });
        return await panelData(req, res, session);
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
