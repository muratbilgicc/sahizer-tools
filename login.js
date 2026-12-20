// Giriş sayfası: hata/bilgi mesajları, parola göster/gizle, Caps Lock uyarısı.
(function () {
  'use strict';
  var params = new URLSearchParams(location.search);
  var error = document.getElementById('error'), info = document.getElementById('info');
  var next = params.get('sonraki');
  if (next && next.charAt(0) === '/' && next.charAt(1) !== '/') document.getElementById('next').value = next;
  if (params.get('hata') === 'kilit') { error.textContent = 'Çok fazla hatalı deneme yapıldı. 15 dakika sonra tekrar dene.'; error.hidden = false; }
  else if (params.get('hata')) { error.textContent = 'E-posta veya parola hatalı.'; error.hidden = false; }
  if (params.get('cikis')) { info.textContent = 'Çıkış yapıldı.'; info.hidden = false; }
  if (params.get('sure')) { info.textContent = 'Oturum süren doldu, yeniden giriş yap.'; info.hidden = false; }
  var password = document.getElementById('password'), toggle = document.getElementById('toggle-password');
  toggle.addEventListener('click', function () {
    var show = password.type === 'password';
    password.type = show ? 'text' : 'password';
    toggle.textContent = show ? 'Gizle' : 'Göster';
    toggle.setAttribute('aria-pressed', String(show));
    password.focus();
  });
  password.addEventListener('keyup', function (e) {
    if (e.getModifierState) document.getElementById('caps').hidden = !e.getModifierState('CapsLock');
  });
  var username = document.getElementById('username');
  try { if (params.get('hata')) username.value = sessionStorage.getItem('sahizer.kullanici') || ''; } catch (e) { /* depolama kapalı */ }
  document.getElementById('login-form').addEventListener('submit', function () {
    try { sessionStorage.setItem('sahizer.kullanici', username.value); } catch (e) { /* depolama kapalı */ }
    var button = document.getElementById('submit');
    button.disabled = true;
    button.textContent = 'Giriş yapılıyor…';
  });
  if (params.get('hata')) password.focus();
})();
