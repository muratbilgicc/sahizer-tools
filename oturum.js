// Üst çubuğa oturum bilgisi ve çıkış düğmesi ekler; oturum süresi dolunca giriş ekranına döner.
(function () {
  'use strict';
  const actions = document.querySelector('.topbar-actions');
  if (!actions) return;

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
    try { localStorage.removeItem('sahizer.ogretmenPanosu.data'); } catch { /* depolama kapalı */ }
  });

  let expiry = null;
  async function check() {
    try {
      const res = await fetch('/api/me', { credentials: 'same-origin', cache: 'no-store' });
      if (res.status === 401) {
        location.href = '/login?sure=1&sonraki=' + encodeURIComponent(location.pathname + location.search);
        return;
      }
      if (!res.ok) return;
      const me = await res.json();
      who.textContent = me.kullanici;
      who.title = 'Oturum bitişi: ' + new Date(me.bitis).toLocaleString('tr-TR');
      expiry = new Date(me.bitis).getTime();
    } catch { /* Ağ hatası: sonraki denetimde tekrar denenir. */ }
  }
  check();
  // Sekme yeniden görünür olduğunda ve süre dolduğunda oturumu denetle.
  document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
  setInterval(() => { if (expiry && Date.now() >= expiry) check(); }, 60 * 1000);
})();
