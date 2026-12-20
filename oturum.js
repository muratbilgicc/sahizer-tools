// Üst çubuğa oturum bilgisi ve çıkış düğmesi ekler.
// Oturum kullanıldıkça sunucuda kendiliğinden uzar. Uzun süre işlem yapılmazsa:
//  - süre bitmeden 10 dakika önce uyarı gösterilir ("Oturumu uzat"),
//  - süre bitince, sayfada açık çalışma yoksa giriş ekranına dönülür; açık çalışma varsa
//    sayfa yerinde kalır ve yeni sekmede giriş yapma bağlantısı gösterilir (çalışma kaybolmaz).
(function () {
  'use strict';
  const actions = document.querySelector('.topbar-actions');
  if (!actions) return;
  const WARN_MS = 10 * 60 * 1000;

  const form = document.createElement('form');
  form.method = 'post';
  form.action = '/api/logout';
  form.className = 'session-box';
  const who = document.createElement('span');
  who.className = 'session-user';
  const button = document.createElement('button');
  button.type = 'submit';
  button.className = 'help-trigger';
  button.textContent = 'Çıkış';
  form.append(who, button);
  actions.append(form);
  // Paylaşılan bilgisayarda bir sonraki kullanıcı önceki verileri görmesin.
  form.addEventListener('submit', () => {
    try {
      for (const key of Object.keys(localStorage)) if (key.startsWith('sahizer.')) localStorage.removeItem(key);
    } catch { /* depolama kapalı */ }
  });

  const banner = document.createElement('div');
  banner.className = 'session-banner';
  banner.setAttribute('role', 'alert');
  banner.hidden = true;
  document.body.prepend(banner);

  const loginUrl = () => '/login?sure=1&sonraki=' + encodeURIComponent(location.pathname + location.search);
  const working = () => document.body.dataset.calisma === '1';

  function showBanner(text, actionLabel, onAction) {
    const span = document.createElement('span');
    span.textContent = text;
    const children = [span];
    if (actionLabel) {
      const isLink = typeof onAction === 'string';
      const act = document.createElement(isLink ? 'a' : 'button');
      act.textContent = actionLabel;
      act.className = 'session-banner-action';
      if (isLink) { act.href = onAction; act.target = '_blank'; act.rel = 'noopener'; }
      else { act.type = 'button'; act.addEventListener('click', onAction); }
      children.push(act);
    }
    banner.replaceChildren(...children);
    banner.hidden = false;
  }

  function expired() {
    if (!working()) { location.href = loginUrl(); return; }
    showBanner('Oturumun kapandı. Bu sekmedeki çalışman duruyor: yeni sekmede giriş yap, sonra buraya dönüp devam et.', 'Yeni sekmede giriş yap', loginUrl());
  }

  let expiry = null;
  async function check() {
    try {
      const res = await fetch('/api/me', { credentials: 'same-origin', cache: 'no-store' });
      if (res.status === 401) return expired();
      if (!res.ok) return;
      const me = await res.json();
      who.textContent = me.kullanici;
      who.title = 'Oturum bitişi: ' + new Date(me.bitis).toLocaleString('tr-TR');
      expiry = new Date(me.bitis).getTime();
      if (expiry - Date.now() > WARN_MS) banner.hidden = true;
    } catch { /* Ağ hatası: sonraki denetimde tekrar denenir. */ }
  }
  function tick() {
    if (!expiry) return;
    const left = expiry - Date.now();
    if (left <= 0) check();
    else if (left <= WARN_MS) showBanner(`Oturumun ${Math.max(1, Math.round(left / 60000))} dakika içinde kapanacak.`, 'Oturumu uzat', check);
  }
  // Ortak depo (ortak-depo.js) 401 aldığında buraya haber verir.
  window.SahizerOturum = { expired, check };
  check();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
  setInterval(tick, 30 * 1000);
})();
