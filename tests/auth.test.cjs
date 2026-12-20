'use strict';
// Giriş sistemi testleri. Çalıştır: node --test tests/auth.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const { MAX_DATA_BODY, USER_RE, loadConfig, createApp, hashPassword, createSession, readSession, safeNext } = require('../server/server.js');

const PASSWORD = 'dogru-parola-123';
const env = {
  SESSION_SECRET: randomBytes(32).toString('base64url'),
  AUTH_USERS: `sahizer@sahizer.com:${hashPassword(PASSWORD)},rehber:${hashPassword('baska-parola-456')}`,
  COOKIE_SECURE: 'false',
  PUBLIC_DIR: path.join(__dirname, '..'),
  DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'sahizer-veri-')),
};

let server, base, config;
test.before(async () => {
  config = loadConfig(env);
  server = http.createServer(createApp(config));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => new Promise(resolve => server.close(resolve)).then(() => fs.rmSync(env.DATA_DIR, { recursive: true, force: true })));

const get = (p, cookie) => fetch(base + p, { redirect: 'manual', headers: cookie ? { cookie } : {} });
function login(user, password, extra = {}) {
  return fetch(base + '/api/login', {
    method: 'POST', redirect: 'manual',
    headers: { 'content-type': 'application/x-www-form-urlencoded', ...extra },
    body: new URLSearchParams({ kullanici: user, parola: password, sonraki: '/ogretmen-panosu' }),
  });
}
const cookieOf = res => (res.headers.get('set-cookie') || '').split(';')[0];

test('giriş yapılmadan sayfalar giriş ekranına yönlendirir', async () => {
  for (const p of ['/', '/index.html', '/sinif-netleri', '/ogretmen-panosu.html']) {
    const res = await get(p);
    assert.equal(res.status, 303, p);
    assert.match(res.headers.get('location'), /^\/login/, p);
  }
  assert.equal((await get('/ogretmen-panosu')).headers.get('location'), '/login?sonraki=%2Fogretmen-panosu');
});

test('giriş yapılmadan uygulama dosyaları ve API 401 döner', async () => {
  for (const p of ['/workbook.js', '/ogretmen-panosu-engine.js', '/oturum.js', '/ogretmen-panosu.css']) {
    assert.equal((await get(p)).status, 401, p);
  }
  assert.equal((await get('/api/me')).status, 401);
});

test('giriş ekranı ve stil dosyası herkese açıktır, güvenlik başlıkları vardır', async () => {
  const res = await get('/login');
  assert.equal(res.status, 200);
  assert.match(await res.text(), /action="\/api\/login"/);
  assert.equal(res.headers.get('x-frame-options'), 'DENY');
  assert.match(res.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.equal((await get('/studio.css')).status, 200);
  assert.equal((await get('/login.js')).status, 200);
  assert.doesNotMatch(res.headers.get('content-security-policy'), /unsafe-inline/, 'satır içi betik/stil yasak');
  assert.equal((await get('/healthz')).status, 200);
});

test('sunucu kodu, testler ve gizli dosyalar sunulmaz', async () => {
  for (const p of ['/server/server.js', '/tests/auth.test.cjs', '/package.json', '/.env.example', '/Dockerfile', '/%2e%2e/server/server.js', '/..%2fserver%2fserver.js']) {
    const res = await get(p);
    assert.ok([303, 401, 404].includes(res.status) && res.status !== 200, `${p} → ${res.status}`);
  }
});

test('hatalı parola ve bilinmeyen kullanıcı aynı yanıtı alır', async () => {
  const wrong = await login('sahizer@sahizer.com', 'yanlis-parola');
  const unknown = await login('yok', 'yanlis-parola');
  for (const res of [wrong, unknown]) {
    assert.equal(res.status, 303);
    assert.match(res.headers.get('location'), /^\/login\?hata=1/);
    assert.equal(res.headers.get('set-cookie'), null);
  }
});

test('doğru giriş oturum açar, sayfalar ve API açılır, çıkış kapatır', async () => {
  const res = await login('SAHIZER@Sahizer.com', PASSWORD);
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), '/ogretmen-panosu');
  const setCookie = res.headers.get('set-cookie');
  assert.match(setCookie, /HttpOnly/);
  assert.match(setCookie, /SameSite=Lax/);
  const cookie = cookieOf(res);
  assert.equal((await get('/', cookie)).status, 200);
  assert.equal((await get('/ogretmen-panosu-engine.js', cookie)).status, 200);
  const me = await (await get('/api/me', cookie)).json();
  assert.equal(me.kullanici, 'sahizer@sahizer.com');
  assert.equal((await get('/login', cookie)).status, 303, 'girişliyken giriş ekranı uygulamaya yönlendirir');

  const out = await fetch(base + '/api/logout', { method: 'POST', redirect: 'manual', headers: { cookie } });
  assert.equal(out.status, 303);
  assert.match(out.headers.get('set-cookie'), /Max-Age=0/);
});

test('değiştirilmiş, süresi dolmuş veya kaldırılmış kullanıcının çerezi geçersizdir', async () => {
  const token = createSession(config, 'sahizer@sahizer.com');
  assert.ok(readSession(config, token));
  const parts = token.split('.');
  const forged = [parts[0], Buffer.from('rehber').toString('base64url'), ...parts.slice(2)].join('.');
  assert.equal(readSession(config, forged), null, 'kullanıcı adı değiştirilmiş');
  assert.equal(readSession(config, token, Date.now() + (config.sessionSeconds + 5) * 1000), null, 'süresi dolmuş');
  const other = loadConfig({ ...env, SESSION_SECRET: randomBytes(32).toString('base64url') });
  assert.equal(readSession(other, token), null, 'farklı anahtar');
  const removed = loadConfig({ ...env, AUTH_USERS: `rehber:${hashPassword('baska-parola-456')}` });
  assert.equal(readSession(removed, token), null, 'kullanıcı ortamdan çıkarılmış');
  assert.equal((await get('/', `sahizer_oturum=${forged}`)).status, 303);
});

test('tarayıcının aynı siteden gönderdiği form kabul edilir (Origin: null olsa da)', async () => {
  const res = await login('sahizer@sahizer.com', PASSWORD, { origin: 'null', 'sec-fetch-site': 'same-origin' });
  assert.equal(res.status, 303);
  assert.match(res.headers.get('set-cookie') || '', /sahizer_oturum=/);
  assert.equal((await login('sahizer@sahizer.com', PASSWORD, { origin: 'null' })).status, 403, 'Sec-Fetch-Site yoksa null köken reddedilir');
});

test('başka siteden gelen giriş ve çıkış istekleri reddedilir', async () => {
  assert.equal((await login('sahizer@sahizer.com', PASSWORD, { origin: 'https://kotu.example' })).status, 403);
  assert.equal((await login('sahizer@sahizer.com', PASSWORD, { 'sec-fetch-site': 'cross-site' })).status, 403);
  const out = await fetch(base + '/api/logout', { method: 'POST', redirect: 'manual', headers: { origin: 'https://kotu.example' } });
  assert.equal(out.status, 403);
});

test('art arda hatalı denemeden sonra hesap geçici olarak kilitlenir', async () => {
  for (let i = 0; i < 5; i++) await login('rehber', 'yanlis-' + i);
  const locked = await login('rehber', 'baska-parola-456');
  assert.match(locked.headers.get('location'), /hata=kilit/);
  assert.equal(locked.headers.get('set-cookie'), null);
});

test('kullanıcı adı düz ad veya e-posta olabilir', () => {
  for (const ok of ['sahizer', 'sahizer@sahizer.com', 'rehber.ogretmen@okul.k12.tr']) assert.ok(USER_RE.test(ok), ok);
  for (const bad of ['a', 'Sahizer@Sahizer.com', 'x@y', 'a b@c.com', 'a:b@c.com', 'x'.repeat(65)]) assert.ok(!USER_RE.test(bad), bad);
});

test('yönlendirme hedefi yalnızca site içi yollar olabilir', () => {
  assert.equal(safeNext('/ogretmen-panosu'), '/ogretmen-panosu');
  assert.equal(safeNext('/sinif-netleri.html?sinav=lgs'), '/sinif-netleri.html?sinav=lgs');
  for (const bad of ['//kotu.example', 'https://kotu.example', '/\\kotu.example', '/login', 'javascript:alert(1)']) {
    assert.equal(safeNext(bad), '/', bad);
  }
});

test('eksik yapılandırmada sunucu başlamaz', () => {
  const run = extra => spawnSync(process.execPath, [path.join(__dirname, '../server/server.js')], {
    env: { PATH: process.env.PATH, PORT: '0', ...extra }, encoding: 'utf8', timeout: 10000,
  });
  const none = run({});
  assert.equal(none.status, 1);
  assert.match(none.stderr, /SESSION_SECRET/);
  assert.match(none.stderr, /AUTH_USERS/);
  const badHash = run({ SESSION_SECRET: env.SESSION_SECRET, AUTH_USERS: 'sahizer:duzparola' });
  assert.equal(badHash.status, 1);
  assert.match(badHash.stderr, /özeti geçersiz/);
});

test('öğretmen panosu verisi sunucuda saklanır ve yalnızca giriş yapana verilir', async () => {
  const API = base + '/api/pano-verisi';
  const sample = { version: 1, source: 'SINIF DERS NETLERİ.xlsx', loadedAt: '2026-12-20T10:00:00.000Z',
    sheets: { TM: { session: {}, columns: [], classes: {} } }, assignments: [{ sheet: 'TM', cls: '12 TM A', subject: 'MATEMATİK', teacher: 'Hilal Alaca' }], warnings: [] };
  const put = (cookie, body, headers = {}) => fetch(API, { method: 'PUT', headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}), ...headers }, body });

  assert.equal((await fetch(API)).status, 401, 'girişsiz okunamaz');
  assert.equal((await put(null, JSON.stringify(sample))).status, 401, 'girişsiz yazılamaz');

  const cookie = cookieOf(await login('sahizer@sahizer.com', PASSWORD));
  assert.ok(cookie, 'giriş yapılabildi');
  assert.equal((await fetch(API, { headers: { cookie } })).status, 404, 'henüz veri yok');
  assert.equal((await put(cookie, JSON.stringify(sample), { origin: 'https://kotu.example' })).status, 403, 'başka siteden yazılamaz');
  assert.equal((await put(cookie, '{bozuk')).status, 400);
  assert.equal((await put(cookie, JSON.stringify({ ...sample, assignments: [] }))).status, 400, 'boş veri reddedilir');
  assert.equal((await put(cookie, JSON.stringify({ ...sample, version: 2 }))).status, 400);
  assert.equal((await fetch(API, { method: 'PUT', headers: { cookie, 'content-type': 'text/plain' }, body: 'x' })).status, 415);
  const big = await put(cookie, JSON.stringify({ ...sample, pad: 'x'.repeat(MAX_DATA_BODY) })).catch(e => ({ status: 'kesildi', e }));
  assert.ok(big.status === 413 || big.status === 'kesildi', `çok büyük veri reddedilir (${big.status})`);

  const ok = await put(cookie, JSON.stringify(sample));
  assert.equal(ok.status, 200);
  const res = await fetch(API, { headers: { cookie } });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  const back = await res.json();
  assert.equal(back.assignments[0].teacher, 'Hilal Alaca');
  assert.equal(back.savedBy, 'sahizer@sahizer.com');
  assert.ok(Date.parse(back.savedAt));
  assert.deepEqual(fs.readdirSync(env.DATA_DIR).filter(n => n.startsWith('.')), [], 'geçici dosya kalmaz');

  // Sürümler ve geri alma
  await put(cookie, JSON.stringify({ ...sample, source: 'ikinci.xlsx' }));
  const list = await (await fetch(API + '/surumler', { headers: { cookie } })).json();
  assert.equal(list.surumler.length, 2);
  assert.equal(list.surumler[0].kaynak, 'ikinci.xlsx', 'en yeni önce');
  assert.equal(list.surumler[1].ogretmen, 1);
  const undo = (id, headers = {}) => fetch(API + '/geri-al', { method: 'POST', headers: { cookie, 'content-type': 'application/json', ...headers }, body: JSON.stringify({ id }) });
  assert.equal((await undo('../../etc/passwd')).status, 400);
  assert.equal((await undo(list.surumler[1].id, { origin: 'https://kotu.example' })).status, 403);
  assert.equal((await undo(list.surumler[1].id)).status, 200);
  assert.equal((await (await fetch(API, { headers: { cookie } })).json()).source, sample.source, 'eski sürüm geri geldi');
});

test('DATA_DIR tanımlı değilse veri ucu kapalıdır', async () => {
  const off = loadConfig({ ...env, DATA_DIR: '' });
  const srv = http.createServer(createApp(off));
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const cookie = `sahizer_oturum=${createSession(off, 'rehber')}`;
  const res = await fetch(`http://127.0.0.1:${srv.address().port}/api/pano-verisi`, { headers: { cookie } });
  assert.equal(res.status, 503);
  await new Promise(r => srv.close(r));
});

test('ana Excel dosyaları sunucuda sürümlü saklanır', async () => {
  const cookie = cookieOf(await login('sahizer@sahizer.com', PASSWORD));
  const API = base + '/api/dosyalar';
  const xlsx = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(200, 1)]);
  const put = (kind, body, name, headers = {}) => fetch(`${API}/${kind}`, { method: 'PUT', headers: { cookie, 'content-type': 'application/octet-stream', 'x-dosya-adi': encodeURIComponent(name), ...headers }, body });
  assert.equal((await fetch(API)).status, 401);
  assert.equal((await fetch(`${API}/takip`, { method: 'PUT', body: xlsx })).status, 401);
  assert.deepEqual(await (await fetch(API, { headers: { cookie } })).json(), { takip: null, yks: null });
  assert.equal((await fetch(`${API}/takip`, { headers: { cookie } })).status, 404);
  assert.equal((await put('baska', xlsx, 'a.xlsx')).status, 404, 'bilinmeyen tür');
  assert.equal((await put('takip', Buffer.from('düz metin '.repeat(20)), 'a.xlsx')).status, 400, 'xlsx olmayan içerik');
  assert.equal((await put('takip', xlsx, 'a.exe')).status, 400, 'yanlış uzantı');
  assert.equal((await put('takip', xlsx, 'a.xlsx', { origin: 'https://kotu.example' })).status, 403);
  assert.equal((await put('takip', xlsx, 'SINIF DERS NETLERİ.xlsx')).status, 200);
  const meta = await (await fetch(API, { headers: { cookie } })).json();
  assert.equal(meta.takip.ad, 'SINIF DERS NETLERİ.xlsx');
  assert.equal(meta.takip.kaydeden, 'sahizer@sahizer.com');
  const got = await fetch(`${API}/takip`, { headers: { cookie } });
  assert.equal(got.status, 200);
  assert.equal(decodeURIComponent(got.headers.get('x-dosya-adi')), 'SINIF DERS NETLERİ.xlsx');
  assert.ok(Buffer.from(await got.arrayBuffer()).equals(xlsx));
  for (let i = 0; i < 12; i++) await put('takip', xlsx, `s${i}.xlsx`);
  const files = fs.readdirSync(path.join(env.DATA_DIR, 'dosyalar', 'takip'));
  assert.equal(files.filter(f => f.endsWith('.xlsx')).length, 10, 'son 10 sürüm tutulur');
});

test('soru sayısı ayarları sunucuda saklanır ve süzülür', async () => {
  const cookie = cookieOf(await login('sahizer@sahizer.com', PASSWORD));
  const API = base + '/api/ayarlar';
  assert.equal((await fetch(API)).status, 401);
  assert.deepEqual((await (await fetch(API, { headers: { cookie } })).json()).sorular, {});
  const res = await fetch(API, { method: 'PUT', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify({ sorular: { 'TYT|Türkçe': 40, 'kotu<script>': 5, 'TYT|Geometri': 0, 'AYT|Fizik': 14.5 } }) });
  assert.equal(res.status, 200);
  assert.deepEqual((await (await fetch(API, { headers: { cookie } })).json()).sorular, { 'TYT|Türkçe': 40 });
});

test('etkin kullanımda oturum süresi uzatılır', async () => {
  const short = loadConfig({ ...env, SESSION_HOURS: '1' });
  const srv = http.createServer(createApp(short));
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${srv.address().port}/api/me`;
  const fresh = await fetch(url, { headers: { cookie: `sahizer_oturum=${createSession(short, 'rehber')}` } });
  assert.equal(fresh.headers.get('set-cookie'), null, 'taze oturum yenilenmez');
  const old = createSession(short, 'rehber', Date.now() - 40 * 60 * 1000);
  const res = await fetch(url, { headers: { cookie: `sahizer_oturum=${old}` } });
  assert.equal(res.status, 200);
  assert.match(res.headers.get('set-cookie') || '', /sahizer_oturum=v1\./, 'yarısı geçmiş oturum yenilenir');
  await new Promise(r => srv.close(r));
});
