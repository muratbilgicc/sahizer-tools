/* YKS Ders Tablosu — arayüz. Motor: yks-tablo-engine.js, ortak depo: ortak-depo.js */
(function () {
  'use strict';
  const engine = window.YKSNetEngine;
  const depo = window.SahizerDepo;
  const q = id => document.getElementById(id);
  const state = { source: null, target: null, prepared: null, filter: 'TÜMÜ', search: '', taskId: 0, busy: false, exporting: false, overwrite: false };
  const sourceInput = q('source-file'), targetInput = q('target-file'), sourceDrop = q('source-drop'),
    sourcePanel = q('source-panel'), targetPanel = q('target-panel'), statusStrip = q('status-strip'),
    targetTitle = q('target-title'), run = q('run-button'), results = q('results'), errorBox = q('error-box'),
    resetAllBtn = q('reset-all'), toggleGuide = q('toggle-guide'), guideDrawer = q('guide-drawer');
  const netFormat = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const intFormat = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 0 });
  const DEFAULT_NAME = 'YKS SINIF DERS NETLERİ.xlsx';
  const el = (tag, attrs = {}, ...children) => {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) { if (k === 'class') node.className = v; else node.setAttribute(k, v); }
    for (const c of children.flat()) if (c !== null && c !== undefined) node.append(c);
    return node;
  };

  toggleGuide.addEventListener('click', () => {
    const open = guideDrawer.hidden;
    guideDrawer.hidden = !open;
    toggleGuide.setAttribute('aria-expanded', String(open));
  });

  function updateVisualState() {
    const hasSource = Boolean(state.source);
    sourcePanel.classList.toggle('is-ready', hasSource);
    targetPanel.classList.toggle('is-ready', Boolean(state.target));
    statusStrip.classList.toggle('ready', hasSource && !state.busy);
    resetAllBtn.hidden = !hasSource && !state.target;
    depo.setWorking(hasSource || Boolean(state.target));
  }
  function setBusy(busy) {
    state.busy = busy;
    run.disabled = !state.source || busy;
    q('run-button-text').textContent = busy ? 'Eşleştiriliyor…' : state.prepared ? 'Önizlemeyi yenile' : 'Aktarımı önizle';
    updateVisualState();
  }
  function error(message, { keepPreview = false } = {}) {
    if (keepPreview && state.prepared) {
      const box = q('index-download-status');
      box.textContent = String(message || 'Bilinmeyen hata');
      box.dataset.error = '1';
      return;
    }
    errorBox.hidden = false;
    q('error-text').textContent = String(message || 'Bilinmeyen hata');
    q('action-hint').textContent = 'Dosyanı kontrol edip tekrar deneyebilirsin.';
    results.hidden = true;
  }
  function clearError() { errorBox.hidden = true; q('error-text').textContent = ''; delete q('index-download-status').dataset.error; }
  function sizeText(size) { return size < 1024 ? size + ' B' : size < 1048576 ? (size / 1024).toFixed(1) + ' KB' : (size / 1048576).toFixed(1) + ' MB'; }
  function fileCheck(file) {
    if (!file) return false;
    if (!file.name.toLowerCase().endsWith('.xlsx')) { error('Lütfen yalnızca .xlsx uzantılı Excel dosyası seç.'); return false; }
    if (!file.size || file.size > 15 * 1024 * 1024) { error('Dosya boş veya 15 MB sınırını aşıyor.'); return false; }
    return true;
  }

  function showSource(file) {
    sourceDrop.classList.toggle('has-file', Boolean(file));
    q('source-title').textContent = file ? 'Farklı bir takip Excel’i seç' : 'Takip Excel’ini seç veya sürükle';
    q('source-subtitle').textContent = file ? '' : 'SINIF DERS NETLERİ.xlsx · Maks. 15 MB';
    q('source-info').hidden = !file;
    if (file) { q('source-filename').textContent = file.name; q('source-size').textContent = sizeText(file.size); }
  }
  function showTarget(file) {
    q('target-badge').textContent = file ? 'Okulun YKS dosyası' : 'Henüz seçilmedi';
    targetTitle.textContent = file ? file.name : 'Dosya seçmezsen boş şablon kullanılır';
    q('choose-target').setAttribute('aria-pressed', String(Boolean(file)));
    q('replace-target').hidden = !file;
    q('export-name').textContent = file ? file.name : DEFAULT_NAME;
  }
  function chooseSource(file) {
    if (!fileCheck(file)) return;
    state.source = file;
    showSource(file);
    q('action-hint').textContent = 'Kaynak Excel yüklendi. Önizleme hazırlanıyor…';
    clearError(); setBusy(false); process();
  }
  function chooseTarget(file) {
    if (!fileCheck(file)) return;
    state.target = file;
    showTarget(file);
    clearError(); updateVisualState();
    if (state.source) process();
  }
  function resetTemplate() {
    state.target = null; targetInput.value = '';
    showTarget(null);
    updateVisualState();
    if (state.source) process();
  }
  function resetAll() {
    state.taskId++; Object.assign(state, { source: null, prepared: null, target: null, filter: 'TÜMÜ', search: '', overwrite: false });
    sourceInput.value = ''; targetInput.value = ''; q('overwrite-existing').checked = false;
    showSource(null); showTarget(null);
    q('class-search').value = '';
    selectTab('TÜMÜ');
    results.hidden = true; clearError();
    q('action-hint').textContent = 'Başlamak için sol karttan Sınıf Ders Netleri takip Excel’ini yükle.';
    setBusy(false);
  }
  function bindDropArea(panel, dropzone, onFile) {
    for (const ev of ['dragenter', 'dragover']) panel.addEventListener(ev, e => { e.preventDefault(); e.stopPropagation(); panel.classList.add('dragging'); dropzone?.classList.add('dragging'); });
    for (const ev of ['dragleave', 'drop']) panel.addEventListener(ev, e => { e.preventDefault(); e.stopPropagation(); panel.classList.remove('dragging'); dropzone?.classList.remove('dragging'); });
    panel.addEventListener('drop', e => { const f = e.dataTransfer?.files?.[0]; if (f) onFile(f); });
  }
  function selectTab(sheet) {
    state.filter = sheet;
    document.querySelectorAll('#filter-tabs .sheet-tab').forEach(t => {
      const sel = t.dataset.sheet === sheet;
      t.classList.toggle('active', sel);
      t.setAttribute('aria-selected', String(sel));
      t.tabIndex = sel ? 0 : -1;
    });
  }
  function initDrop() {
    sourceDrop.addEventListener('click', () => sourceInput.click());
    sourceInput.addEventListener('change', () => { if (sourceInput.files?.length) { chooseSource(sourceInput.files[0]); sourceInput.value = ''; } });
    bindDropArea(sourcePanel, sourceDrop, chooseSource);
    bindDropArea(targetPanel, null, chooseTarget);
    q('remove-source').addEventListener('click', e => { e.stopPropagation(); resetAll(); });
    q('choose-target').addEventListener('click', () => targetInput.click());
    q('replace-target').addEventListener('click', () => targetInput.click());
    targetInput.addEventListener('change', () => { if (targetInput.files?.length) chooseTarget(targetInput.files[0]); targetInput.value = ''; });
    q('reset-template').addEventListener('click', resetTemplate);
    resetAllBtn.addEventListener('click', resetAll);
    run.addEventListener('click', process);
    q('download-template').addEventListener('click', () => downloadBlob(new Blob([engine.templateBytes()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'YKS_SINIF_DERS_NETLERI_SABLON.xlsx'));
    q('export-button').addEventListener('click', exportFile);
    q('overwrite-existing').addEventListener('change', e => { state.overwrite = e.target.checked; process(); });
    const tabs = Array.from(document.querySelectorAll('#filter-tabs .sheet-tab'));
    tabs.forEach((tab, i) => {
      tab.addEventListener('click', () => { selectTab(tab.dataset.sheet); renderPreview(); });
      tab.addEventListener('keydown', e => {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
        const next = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
        next.focus(); next.click();
      });
    });
    selectTab('TÜMÜ');
    q('class-search').addEventListener('input', e => { state.search = e.target.value.trim().toLocaleLowerCase('tr-TR'); renderPreview(); });
  }

  async function process() {
    if (!state.source) return;
    const task = ++state.taskId;
    state.prepared = null; results.hidden = true; clearError(); setBusy(true);
    q('action-hint').textContent = 'Şube, ders ve deneme eşleştirmesi yapılıyor…';
    try {
      const source = await state.source.arrayBuffer();
      const target = state.target ? await state.target.arrayBuffer() : null;
      const prepared = await engine.prepare(source, target, { overwrite: state.overwrite });
      if (task !== state.taskId) return;
      if (prepared.swapped) {
        // Dosyalar ters seçilmiş: kartları da düzelt.
        [state.source, state.target] = [state.target, state.source];
        showSource(state.source); showTarget(state.target);
      }
      state.prepared = prepared;
      renderResults(prepared);
      q('index-download-status').textContent = '';
      results.hidden = false;
      q('action-hint').textContent = 'Önizleme hazır. Ders sekmelerini inceleyip güncel Excel’i indirebilirsin.';
    } catch (e) { if (task === state.taskId) error(e.message || 'Dosya işlenemedi.'); }
    finally { if (task === state.taskId) setBusy(false); }
  }

  function renderResults(prepared) {
    const s = prepared.summary;
    q('stat-classes').textContent = s.matchedClasses + '/' + s.totalClasses;
    q('stat-preserved').textContent = intFormat.format(s.preserved);
    q('stat-filled').textContent = intFormat.format(s.filled + s.updated);
    q('stat-empty').textContent = intFormat.format(s.empty);
    const trialText = s.trials.length ? s.trials.map(n => n + '.').join(', ') + ' deneme' : 'deneme yok';
    q('results-meta').textContent = `${trialText} · Türkçe, Matematik, Sosyal ve Fen sayfaları`;
    q('scope-pill').textContent = `${s.trials.length ? s.trials[0] + '–' + s.trials[s.trials.length - 1] + '. deneme' : 'Tüm denemeler'} · 4 ders sayfası`;
    q('overwrite-row').hidden = !(s.differing || state.overwrite);
    q('overwrite-label').textContent = `Takip dosyasında farklı olan dolu hücreleri güncelle (${intFormat.format(s.differing)} hücre)`;
    q('table-foot-rule').textContent = state.overwrite ? 'Farklı olan dolu hücreler takip dosyasındaki netle güncellenir.' : 'Dolu hücreler korunur, yalnızca boş alanlar tamamlanır.';

    const counts = { TÜMÜ: prepared.rows.length, TÜRKÇE: 0, MATEMATİK: 0, SOSYAL: 0, FEN: 0 };
    for (const r of prepared.rows) if (counts[r.sheet] !== undefined) counts[r.sheet]++;
    for (const [sheet, cnt] of Object.entries(counts)) { const b = document.querySelector(`[data-count="${sheet}"]`); if (b) b.textContent = cnt; }

    const notices = [];
    if (prepared.swapped) notices.push('Dosyalar ters seçilmişti; yerlerini düzelttim. Sol kart: Sınıf Ders Netleri, sağ kart: YKS Ders Tablosu.');
    if (prepared.usedTemplate) notices.push('Boş şablon kullanılıyor: indirilen dosyada yalnızca takip dosyasındaki netler olur, okulun YKS dosyasındaki açıklama ve biçimler olmaz. Okulun dosyası varsa sağ karttan seç.');
    if (s.missingTrialColumns.length) {
      const shown = s.missingTrialColumns.slice(0, 6).join(', ');
      notices.push(`Takip dosyasında net olan ama YKS dosyasında sütunu olmayan denemeler var: ${shown}${s.missingTrialColumns.length > 6 ? ` ve ${s.missingTrialColumns.length - 6} tane daha` : ''}. Excel’de ilgili derse "N. DENEME" sütunu ekleyip dosyayı yeniden seç.`);
    }
    if (s.notInSource.length) notices.push('Takip dosyasında bulunamayan şubeler: ' + s.notInSource.join(', '));
    if (s.notInTarget.length) notices.push('YKS dosyasında satırı olmayan şubeler: ' + s.notInTarget.join(', '));
    const warningBox = q('warning-box');
    warningBox.replaceChildren(...notices.map(t => el('li', {}, t)));
    warningBox.hidden = notices.length === 0;

    const grid = q('breakdown-grid'); grid.replaceChildren();
    for (const [sheet, item] of Object.entries(s.sheetStats)) {
      const percentage = item.slots ? Math.round(100 * item.filled / item.slots) : 0;
      const bar = el('div'); bar.style.width = percentage + '%';
      grid.append(el('div', { class: 'breakdown-item' },
        el('div', { class: 'breakdown-top' }, el('span', {}, sheet.toLocaleLowerCase('tr-TR').replace(/^./, c => c.toLocaleUpperCase('tr-TR'))), el('span', {}, item.filled + ' / ' + item.slots)),
        el('div', { class: 'progress' }, bar),
        el('div', { class: 'breakdown-detail' }, item.filled + ' hücre yazılacak')));
    }
    const head = q('preview-head');
    head.replaceChildren(el('th', { scope: 'col' }, 'Şube'), el('th', { scope: 'col' }, 'Sayfa'), el('th', { scope: 'col' }, 'Ders'),
      ...s.trials.map(n => el('th', { scope: 'col', class: 'num-col' }, `${n}. Deneme`)), el('th', { scope: 'col' }, 'Durum'));
    renderPreview();
  }

  const formatCell = v => v === null || v === '' ? '—' : Number.isFinite(Number(v)) ? netFormat.format(Number(v)) : String(v);
  const STATUS_CLASS = { yeni: ' net-new', guncellendi: ' net-updated', farkli: ' net-diff', bos: ' net-blank' };
  function rowStatus(trials) {
    const st = trials.map(t => t.status);
    if (st.includes('guncellendi')) return ['Güncellendi', ''];
    if (st.every(x => x === 'korundu' || x === 'farkli')) return [st.includes('farkli') ? 'Farklı değer var' : 'Korundu', st.includes('farkli') ? ' partial' : ''];
    if (st.every(x => x === 'bos')) return ['Kaynakta boş', ' partial'];
    if (st.includes('bos')) return ['Eksik deneme var', ' partial'];
    return ['Tamamlandı', ''];
  }
  function renderPreview() {
    const prepared = state.prepared; if (!prepared) return;
    const trialsAll = prepared.summary.trials;
    q('active-filter-heading').textContent = state.filter === 'TÜMÜ' ? 'Tüm Ders Sayfaları' : state.filter + ' Sayfası';
    const rows = prepared.rows.filter(r => (state.filter === 'TÜMÜ' || r.sheet === state.filter) &&
      (!state.search || (r.className + ' ' + r.subject + ' ' + r.sheet).toLocaleLowerCase('tr-TR').includes(state.search) || engine.normalize(r.className + ' ' + r.subject + ' ' + r.sheet).includes(engine.normalize(state.search))));
    const tbody = q('preview-body');
    tbody.replaceChildren(...rows.map(r => {
      const byN = new Map(r.trials.map(t => [t.n, t]));
      const [label, cls] = rowStatus(r.trials);
      return el('tr', {},
        el('th', { scope: 'row' }, r.className),
        el('td', {}, el('span', { class: 'subject-chip' }, r.sheet)),
        el('td', {}, r.subject),
        ...trialsAll.map(n => {
          const t = byN.get(n);
          if (!t) return el('td', { class: 'num-col net-blank', title: 'Bu ders için bu deneme sütunu yok' }, '·');
          const td = el('td', { class: 'num-col' + (STATUS_CLASS[t.status] || '') }, formatCell(t.value));
          if (t.status === 'farkli') td.title = `Dosyada ${formatCell(t.previous)}, takip dosyasında ${formatCell(t.source)}`;
          if (t.status === 'guncellendi') td.title = `${formatCell(t.previous)} → ${formatCell(t.source)}`;
          return td;
        }),
        el('td', {}, el('span', { class: 'status-chip' + cls }, label)));
    }));
    q('preview-empty').hidden = rows.length > 0;
    q('table-showing').textContent = prepared.rows.length + ' satırdan ' + rows.length + ' satır gösteriliyor';
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob), link = document.createElement('a');
    link.href = url; link.download = filename; document.body.append(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  async function exportFile() {
    if (!state.prepared || state.exporting) return;
    state.exporting = true;
    const btn = q('export-button'); btn.disabled = true;
    const status = q('index-download-status'); delete status.dataset.error;
    const name = state.target ? state.target.name : DEFAULT_NAME;
    try {
      const file = await state.prepared.generate();
      downloadBlob(file, name);
      status.textContent = `"${name}" indirildi. Sunucuya kaydediliyor…`;
      const saved = await depo.putFile('yks', file, name);
      status.textContent = saved.ok
        ? `"${name}" indirildi ve son dosya olarak kaydedildi. Bir dahaki sefere sağ karttaki “Son kaydedilen dosyayı kullan” ile devam edebilirsin.`
        : `"${name}" İndirilenler klasörüne kaydedildi.${saved.unavailable ? '' : ' Sunucuya kaydedilemedi; bir dahaki sefere dosyayı kendin seçmen gerekecek.'}`;
      depo.offerRecent(q('target-recent'), 'yks', chooseTarget);
    } catch (e) { error('Excel dışa aktarılamadı: ' + (e.message || 'Bilinmeyen hata'), { keepPreview: true }); }
    finally { state.exporting = false; btn.disabled = false; }
  }

  initDrop(); updateVisualState();
  depo.offerRecent(q('source-recent'), 'takip', chooseSource);
  depo.offerRecent(q('target-recent'), 'yks', chooseTarget);
})();
