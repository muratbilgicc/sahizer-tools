/**
 * Sunucudaki ortak depo (yalnızca giriş yapanlar): son ana Excel dosyaları, öğretmen panosu verisi
 * ve soru sayısı ayarları. Statik sunucuda (yerel deneme) uçlar yoktur; o zaman her işlev sessizce
 * "kullanılamıyor" döner ve araçlar yalnızca tarayıcıda çalışır.
 */
(function (root) {
  'use strict';
  const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  const KIND_LABEL = { takip: 'Sınıf Ders Netleri', yks: 'YKS Ders Tablosu' };
  const dateFmt = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  const isJson = res => /json/.test(res.headers.get('content-type') || '');

  async function call(url, init = {}) {
    try {
      const res = await fetch(url, { credentials: 'same-origin', cache: 'no-store', ...init });
      if (res.status === 401) { if (root.SahizerOturum) root.SahizerOturum.expired(); else location.href = '/login?sure=1&sonraki=' + encodeURIComponent(location.pathname + location.search); return null; }
      return res;
    } catch { return null; }
  }

  /** {takip: meta|null, yks: meta|null} veya depo yoksa null. */
  async function list() {
    const res = await call('/api/dosyalar');
    return res && res.ok && isJson(res) ? res.json() : null;
  }

  /** Kayıtlı son dosyayı File olarak getirir. */
  async function getFile(kind) {
    const res = await call('/api/dosyalar/' + kind);
    if (!res || !res.ok) throw new Error('Kayıtlı dosya alınamadı. Sayfayı yenileyip tekrar dene.');
    const name = decodeURIComponent(res.headers.get('x-dosya-adi') || KIND_LABEL[kind] + '.xlsx');
    return new File([await res.blob()], name, { type: XLSX_TYPE, lastModified: Date.parse(res.headers.get('x-kaydedilme')) || Date.now() });
  }

  async function putFile(kind, blob, name) {
    const res = await call('/api/dosyalar/' + kind, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream', 'X-Dosya-Adi': encodeURIComponent(name) }, body: blob });
    return { ok: Boolean(res && res.ok), unavailable: !res || res.status === 404 && !isJson(res) || res.status === 503 };
  }

  async function putDataset(dataset) {
    const res = await call('/api/pano-verisi', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(dataset) });
    return { ok: Boolean(res && res.ok), unavailable: !res || (res.status === 404 && !isJson(res)) || res.status === 503 };
  }

  async function getSettings() {
    const res = await call('/api/ayarlar');
    return res && res.ok && isJson(res) ? res.json() : null;
  }
  async function putSettings(settings) {
    const res = await call('/api/ayarlar', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(settings) });
    return Boolean(res && res.ok);
  }

  const describe = meta => `${meta.ad} · ${dateFmt.format(new Date(meta.zaman))}${meta.kaydeden ? ' · ' + meta.kaydeden : ''}`;

  /**
   * Bir dosya kartına "Son kaydedilen dosyayı kullan" düğmesi ekler.
   * @param {HTMLElement} host  düğmenin ekleneceği kapsayıcı
   * @param {'takip'|'yks'} kind
   * @param {(file: File) => void} onFile
   */
  async function offerRecent(host, kind, onFile, { autoUse = false } = {}) {
    if (!host) return null;
    const metas = await list();
    const meta = metas && metas[kind];
    host.replaceChildren();
    host.hidden = !meta;
    if (!meta) return null;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'recent-file';
    const strong = document.createElement('strong');
    strong.textContent = 'Son kaydedilen dosyayı kullan';
    const small = document.createElement('small');
    small.textContent = describe(meta);
    button.append(strong, small);
    const use = async () => {
      button.disabled = true;
      strong.textContent = 'Getiriliyor…';
      try { onFile(await getFile(kind)); strong.textContent = 'Son kaydedilen dosyayı kullan'; }
      catch (e) { strong.textContent = e.message; }
      finally { button.disabled = false; }
    };
    button.addEventListener('click', use);
    host.append(button);
    if (autoUse) use();
    return meta;
  }

  /** Sayfada işlenmekte olan dosya varken oturum süresi dolarsa sayfa değiştirilmez (oturum.js). */
  function setWorking(on) { document.body.dataset.calisma = on ? '1' : ''; }

  root.SahizerDepo = { list, getFile, putFile, putDataset, getSettings, putSettings, offerRecent, describe, setWorking, KIND_LABEL };
})(window);
