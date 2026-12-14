(function () {
  'use strict';

  const engine = window.SinifNetleriEngine;
  const get = id => document.getElementById(id);
  const target = get('target');
  const reportInput = get('report');
  const reportDrop = get('report-drop');
  const targetPicker = get('choose-target');
  const chooseTemplate = get('choose-template');
  const replaceTarget = get('replace-target');
  const templateDownload = get('download-template');
  const reportList = get('report-list');
  const preview = get('preview');
  const results = get('results');
  const exportButton = get('export');
  const status = get('status');
  const errorBox = get('transfer-error');
  const workbookType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  const downloadStatus = get('download-status');
  const format = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 2 });
  const reports = new Map();
  const requestedTool = new URLSearchParams(window.location.search).get('sinav');
  const isMezunTransfer = requestedTool === '12-mezun';
  const tool = isMezunTransfer ? {
    kind: 'YKS',
    title: '12–Mezun YKS Aktarımı',
    description: 'K12.net’ten aldığın tek rapordaki TYT ve AYT netlerini kurum dosyasının TM, MF, TYT ve TS sekmelerinde seçtiğin denemeye yaz.',
    heading: '12-Mezun Şube Gelişim Raporu',
    help: 'K12.net’ten indirdiğin ham Excel dosyası.',
    guideSource: '12-MEZUN ŞUBE GELİŞİM RAPORU.xlsx dosyasını yükle. Okul, sınav tarihi, Din Kültürü ve YKS toplamı gibi sütunları silmen gerekmez.',
    guideTrial: 'Kurumun Sınıf Ders Netleri Excel’ini seç. Videodaki aktarım için rapor kartına 4 yaz. TYT ve AYT netleri seçtiğin aynı satıra gider.',
    guideExample: '12 TS-A → TS → 4. deneme. Tarih-1, Tarih-2 ve Felsefe Grubu kendi sütunlarına gider.'
  } : requestedTool === 'lgs' ? {
    kind: 'LGS',
    title: 'LGS Şube Netlerini Aktar',
    description: 'Rapordaki beş dersin şube netlerini, takip Excel’indeki LGS sekmesinde ilgili denemeye aktar.',
    heading: 'Kaynak LGS raporu',
    help: '8. Sınıf Şube Gelişim Raporu veya LGS sınav raporu.',
    guideSource: 'K12.net’ten indirdiğin 8. Sınıf Şube Gelişim Raporu’nu seç. Din Kültürü ve toplam net sütunlarını Excel’de silmene gerek yok.',
    guideTrial: 'Sınıf Ders Netleri Excel’ini seç. Rapor kartında hangi LGS deneme satırının doldurulacağını kontrol et.',
    guideExample: '8 CÖ-A → LGS sekmesi → CÖ-A, 4. deneme → beş dersin neti'
  } : requestedTool === 'yks' ? {
    kind: 'YKS',
    title: 'YKS Şube Netlerini Aktar',
    description: 'Tek YKS raporundan TM, MF, TYT ve TS (Sözel) şube netlerini Sınıf Ders Netleri dosyasına aktar.',
    heading: 'Kaynak YKS raporu',
    help: 'Genel İstatistikler sayfası olan YKS raporu (.xlsx).',
    guideSource: 'K12.net’ten indirdiğin YKS şube gelişim raporunu seç. Okul, sınav tarihi ve kullanılmayan ders sütunları dosyada kalabilir.',
    guideTrial: 'Sınıf Ders Netleri Excel’ini seç ve hedef deneme numarasını gir. TYT ve AYT aynı satıra yazılır. Gerekirse AYT için ayrı bir satır seç.',
    guideExample: '12 TS-A → TS sekmesi → 4. deneme. TYT Felsefe ve AYT Felsefe Grubu ayrı sütunlara gider.'
  } : null;
  const kinds = tool ? [tool.kind] : ['YKS', 'LGS'];
  let targetMode = null;
  let loadingReports = false;
  let prepared = null;
  let revision = 0;
  let exporting = false;

  if (tool) {
    document.title = tool.title + ' · Sahizer Tools';
    get('tool-title').textContent = tool.title;
    get('tool-description').textContent = tool.description;
    get('report-heading').textContent = tool.heading;
    get('report-help').textContent = tool.help;
    get('guide-source').textContent = tool.guideSource;
    get('guide-trial').textContent = tool.guideTrial;
    get('guide-example').textContent = tool.guideExample;
    reportInput.multiple = false;
    document.querySelector('[data-tool="combined"]').removeAttribute('aria-current');
    document.querySelector(`[data-tool="${requestedTool}"]`).setAttribute('aria-current', 'page');
  }
  if (isMezunTransfer) {
    get('target-help').textContent = 'Dört YKS sekmesini içeren mevcut takip dosyanı yükle.';
    get('target-picker-label').textContent = 'Sınıf Ders Netleri dosyasını seç';
    get('target-picker-hint').textContent = 'Videoda SINIF DERS NETLERİ (2).xlsx kullanılıyor.';
    get('guide-preview').textContent = 'TM, MF, TYT ve TS sekmelerine göz at. Uyarıları kontrol et. Excel’i indirip tarayıcının İndirilenler listesinden aç.';
    chooseTemplate.hidden = templateDownload.hidden = true;
  }

  function message(value, error = false) {
    status.textContent = error ? 'Dosyanı kontrol edip tekrar deneyebilirsin.' : value;
    get('error-message').textContent = error ? value : '';
    errorBox.hidden = !error;
  }

  function setStep(number) {
    document.querySelectorAll('.step').forEach((step, index) => {
      step.classList.toggle('active', index <= number);
      if (index === number) step.setAttribute('aria-current', 'step');
      else step.removeAttribute('aria-current');
    });
  }

  function canPreview() {
    return !loadingReports && reports.size > 0 && targetMode !== null && trialFieldsValid();
  }

  function trialFieldsValid() {
    return [...reportList.querySelectorAll('input[type="number"]:enabled')].every(input => input.validity.valid);
  }

  function invalidate() {
    revision++;
    prepared = null;
    results.hidden = true;
    downloadStatus.textContent = '';
    downloadStatus.removeAttribute('data-error');
    preview.disabled = !canPreview();
    setStep(0);
  }

  function showReadiness() {
    if (!reports.size) {
      message(isMezunTransfer ? 'Önce 12-Mezun Şube Gelişim Raporu’nu seç.'
        : tool ? `Başlamak için ${tool.kind} raporunu seç.` : 'Başlamak için bir YKS veya LGS raporu seç.');
      return;
    }
    if (!targetMode) {
      message(isMezunTransfer ? 'Kurumun Sınıf Ders Netleri dosyasını seç.' : 'Sınıf Ders Netleri dosyanı seç veya boş şablonla başla.');
    } else {
      message(trialFieldsValid() ? 'Dosyalar ve deneme seçildi. Şimdi aktarılacak netlere göz at.'
        : 'Rapor kartındaki hedef deneme numarasını gir.');
    }
  }

  function appendTrialInputs(container, data, values, separateAyt) {
    const combinedYks = data.sessions.includes('TYT') && data.sessions.includes('AYT');
    for (const session of data.sessions) {
      if (isMezunTransfer && combinedYks && session === 'AYT') continue;
      const wrapper = document.createElement('div');
      wrapper.className = 'trial';
      const label = document.createElement('label');
      label.htmlFor = 'trial-' + session;
      label.textContent = combinedYks && session === 'TYT' ? 'Hedef deneme satırı' : `Hedef ${session} denemesi`;
      const input = document.createElement('input');
      input.id = label.htmlFor;
      input.name = session;
      input.type = 'number';
      input.min = '1';
      input.step = '1';
      input.required = true;
      const number = data.numbers[session];
      const value = values.get(session) ?? number ?? (session === 'AYT' ? data.numbers.TYT : null) ?? null;
      if (value !== null) input.value = value;
      const hint = document.createElement('p');
      hint.className = 'hint';
      hint.id = 'hint-' + session;
      input.setAttribute('aria-describedby', hint.id);
      hint.textContent = number ? `${session} ${number}. deneme bulundu.` : `${session} deneme numarasını gir.`;
      if (isMezunTransfer && combinedYks) {
        hint.textContent = 'Videodaki örnek için 4 yaz. TYT ve AYT bu satıra birlikte işlenir.';
      }
      label.append(input);
      wrapper.append(label, hint);
      if (combinedYks && session === 'AYT') {
        const separate = document.createElement('input');
        separate.type = 'checkbox';
        separate.id = 'separate-ayt';
        separate.checked = separateAyt;
        const option = document.createElement('label');
        option.className = 'trial-option';
        option.append(separate, ' AYT için ayrı deneme satırı seç');
        const update = () => {
          input.disabled = wrapper.hidden = !separate.checked;
          if (separate.checked && !input.value) input.value = container.querySelector('#trial-TYT').value;
        };
        separate.addEventListener('input', update);
        update();
        container.append(option);
      }
      container.append(wrapper);
    }
  }

  function renderReports(replaced) {
    const values = new Map([...reportList.querySelectorAll('input[type="number"]')].map(input => [input.name, input.value]));
    const separateAyt = reportList.querySelector('#separate-ayt')?.checked && !replaced.has('YKS');
    reportList.replaceChildren();
    for (const kind of kinds) {
      const entry = reports.get(kind);
      if (!entry) continue;
      const row = get('report-row').content.cloneNode(true);
      row.querySelector('strong').textContent = entry.file.name;
      row.querySelector('small').textContent = `${kind} · ${entry.data.classes.size} şube`;
      const remove = row.querySelector('button');
      remove.setAttribute('aria-label', `${kind} raporunu kaldır`);
      remove.addEventListener('click', () => {
        if (loadingReports) return;
        reports.delete(kind);
        renderReports(new Set());
        invalidate();
        showReadiness();
        reportDrop.focus();
      });
      appendTrialInputs(row.querySelector('.report-trials'), entry.data, replaced.has(kind) ? new Map() : values, separateAyt);
      reportList.append(row);
    }
    reportDrop.classList.toggle('has-file', reports.size > 0);
    if (tool) {
      get('report-title').textContent = reports.size ? 'Raporu değiştir' : 'Dosyaya göz at';
      get('report-subtitle').textContent = 'veya Excel dosyasını buraya sürükle';
    } else {
      get('report-title').textContent = reports.size === 2 ? 'İki rapor da seçili'
        : reports.size === 1 ? 'Diğer raporu ekle' : 'Dosyalara göz at';
      get('report-subtitle').textContent = reports.size === 2 ? 'Değiştirmek için yükle veya sürükle'
        : 'veya Excel dosyalarını buraya sürükle';
    }
  }

  function setLoading(loading) {
    loadingReports = loading;
    reportDrop.disabled = loading;
    reportInput.disabled = loading;
    reportList.querySelectorAll('button').forEach(button => { button.disabled = loading; });
    preview.disabled = !canPreview();
  }

  async function chooseReports(files) {
    if (loadingReports || !files.length) return;
    if (files.length > kinds.length) {
      message(tool ? `Bu ekranda bir ${tool.kind} raporu seçebilirsin.`
        : 'Bir YKS ve bir LGS raporu seç. En fazla iki dosya ekleyebilirsin.', true);
      return;
    }
    setLoading(true);
    invalidate();
    message(files.length === 1 ? 'Rapor okunuyor…' : 'Raporlar okunuyor…');
    try {
      const selected = await Promise.all(files.map(async file => {
        try {
          if (!/\.xlsx$/i.test(file.name)) throw new Error('Lütfen .xlsx uzantılı bir rapor seç.');
          const data = await engine.readReport(await file.arrayBuffer());
          const kind = data.sessions.includes('LGS') ? 'LGS' : 'YKS';
          if (tool && kind !== tool.kind) {
            throw new Error(`Bu bir ${kind} raporu. Menüden “${kind} Şube Netlerini Aktar”ı aç.`);
          }
          return [kind, { file, data }];
        } catch (error) {
          throw new Error(`${file.name} — ${error.message}`);
        }
      }));
      const replaced = new Set(selected.map(([kind]) => kind));
      if (replaced.size !== selected.length) throw new Error('Aynı türden iki rapor seçildi. Bir YKS ve bir LGS raporu ekleyebilirsin.');
      for (const [kind, entry] of selected) reports.set(kind, entry);
      renderReports(replaced);
      showReadiness();
    } catch (error) {
      message(error.message, true);
    } finally {
      setLoading(false);
    }
  }

  reportInput.addEventListener('change', () => {
    const files = Array.from(reportInput.files);
    reportInput.value = '';
    chooseReports(files);
  });
  reportDrop.addEventListener('click', () => reportInput.click());
  for (const type of ['dragenter', 'dragover', 'dragleave', 'drop']) {
    reportDrop.addEventListener(type, event => {
      event.preventDefault();
      reportDrop.classList.toggle('dragging', type === 'dragenter' || type === 'dragover');
      if (type === 'drop' && event.dataTransfer?.files.length) chooseReports(Array.from(event.dataTransfer.files));
    });
  }

  function selectTarget(mode) {
    targetMode = mode;
    const existing = mode === 'file';
    get('target-title').textContent = existing ? target.files[0].name : 'Yerleşik boş şablon';
    get('selected-target').hidden = false;
    targetPicker.setAttribute('aria-pressed', String(existing));
    chooseTemplate.setAttribute('aria-pressed', String(!existing));
    replaceTarget.hidden = !existing;
    invalidate();
    if (!loadingReports) showReadiness();
  }

  targetPicker.addEventListener('click', () => {
    if (target.files[0]) selectTarget('file');
    else target.click();
  });
  replaceTarget.addEventListener('click', () => target.click());
  chooseTemplate.addEventListener('click', () => selectTarget('template'));
  target.addEventListener('change', () => {
    if (target.files[0]) selectTarget('file');
  });
  templateDownload.addEventListener('click', () => {
    const blob = new Blob([window.SinifNetleriTemplate()], { type: workbookType });
    download(blob, 'SINIF DERS NETLERİ - Şablon.xlsx');
  });

  reportList.addEventListener('input', () => {
    invalidate();
    if (!loadingReports) showReadiness();
  });

  function renderSection({ sheet, session, trial, subjects, changes }) {
    const section = document.createElement('section');
    section.className = 'preview preview-group';
    const heading = document.createElement('h3');
    heading.textContent = sheet === session ? `${session} · ${trial}. deneme` : `${sheet} · ${session} ${trial}. deneme`;

    const wrapper = document.createElement('div');
    wrapper.className = 'table-wrap';
    wrapper.tabIndex = 0;
    wrapper.setAttribute('role', 'region');
    wrapper.setAttribute('aria-label', heading.textContent + ' şube netleri');
    const table = document.createElement('table');
    const headers = table.createTHead().insertRow();
    for (const subject of ['Şube', ...subjects]) {
      const header = document.createElement('th');
      header.scope = 'col';
      header.textContent = subject;
      headers.append(header);
    }

    const classes = new Map();
    for (const { label, subject, value } of changes) {
      if (!classes.has(label)) classes.set(label, new Map());
      classes.get(label).set(subject, format.format(Number(value)));
    }
    const body = table.createTBody();
    for (const [label, nets] of classes) {
      const row = body.insertRow();
      const header = document.createElement('th');
      header.scope = 'row';
      header.textContent = label.trim();
      row.append(header);
      for (const subject of subjects) row.insertCell().textContent = nets.get(subject) ?? '—';
    }
    wrapper.append(table);
    section.append(heading, wrapper);
    return section;
  }

  function render(data, targetName, trialNumbers) {
    const classes = new Set(data.changes.map(({ label }) => label));
    const subjects = new Set(data.changes.map(({ subject }) => subject));
    get('summary').textContent = `${classes.size} şube · ${subjects.size} ders · ${data.changes.length} yeni net`;
    get('preview-target').textContent = 'Hedef dosya · ' + targetName;
    const counts = [
      data.preserved ? `${data.preserved} dolu hücre korunacak` : '',
      data.rounded ? `${data.rounded} mevcut net 2 basamağa yuvarlanacak` : '',
      data.empty ? `${data.empty} kaynak neti eksik` : ''
    ].filter(Boolean).join(' · ');
    get('preview-counts').textContent = counts;
    get('preview-counts').hidden = !counts;
    const warnings = get('warnings');
    warnings.replaceChildren();
    for (const [label, values] of [
      ['Ana dosyada karşılığı bulunmayan şubeler', data.unmatched],
      ['Raporda karşılığı bulunmayan şubeler', data.missingClasses],
      ['Ana dosyada bulunmayan sekmeler', data.missingSheets],
      ['Ana dosyada bulunmayan deneme satırları', data.missingRows]
    ]) {
      if (!values.length) continue;
      const item = document.createElement('li');
      item.textContent = label + ' — ' + values.join(', ');
      warnings.append(item);
    }
    warnings.hidden = !warnings.childElementCount;

    const navigation = get('preview-nav');
    navigation.replaceChildren();
    const seenSheets = new Set();
    const tables = data.sections.map(section => {
      const table = renderSection(section);
      if (!seenSheets.has(section.sheet)) {
        seenSheets.add(section.sheet);
        table.id = 'sheet-' + section.sheet;
        const link = document.createElement('a');
        link.href = '#' + table.id;
        link.textContent = section.sheet;
        navigation.append(link);
      }
      return table;
    });
    navigation.hidden = seenSheets.size < 2;
    get('changes-table').replaceChildren(...tables);
    get('preview-legend').hidden = !data.sections.some(({ subjects, changes }) =>
      changes.length < subjects.length * new Set(changes.map(({ label }) => label)).size
    );
    get('export-label').textContent = trialNumbers.size === 1
      ? `${[...trialNumbers][0]}. deneme Excel’ini indir` : 'Denemelerin Excel’ini indir';
    if (!data.changes.length) downloadStatus.textContent = 'Bu seçimde doldurulacak boş hücre bulunamadı.';
    get('download-actions').hidden = !data.changes.length;
    get('export-filename').textContent = data.changes.length ? data.filename : '';
    exportButton.disabled = exporting || !data.changes.length;
    results.hidden = false;
  }

  get('transfer').addEventListener('submit', async event => {
    event.preventDefault();
    if (!canPreview()) return;
    invalidate();
    const request = revision;
    const currentReports = kinds.filter(kind => reports.has(kind)).map(kind => reports.get(kind).data);
    const fields = reportList.querySelectorAll('input[type="number"]:enabled');
    const selected = Object.fromEntries([...fields].map(input => [input.name, input.valueAsNumber]));
    if (selected.AYT === undefined && currentReports.some(report => report.sessions.includes('AYT'))) selected.AYT = selected.TYT;
    preview.disabled = true;
    message('Önizleme hazırlanıyor…');
    try {
      const file = targetMode === 'file' ? target.files[0] : null;
      if (file && !/\.xlsx$/i.test(file.name)) throw new Error('Lütfen .xlsx uzantılı bir takip dosyası seç.');
      const targetBytes = file ? await file.arrayBuffer() : window.SinifNetleriTemplate();
      const data = await engine.prepare(targetBytes, currentReports, selected);
      if (request !== revision) return;
      const exams = new Map(data.sections.map(({ session, trial }) => [session, trial]));
      const title = [...exams].map(([session, trial]) => `${session} ${trial}. Deneme`).join(' + ');
      const baseName = file ? file.name.replace(/\.xlsx$/i, '') : 'SINIF DERS NETLERİ';
      prepared = { ...data, filename: `${baseName} - ${title}.xlsx` };
      render(prepared, file?.name || 'Yerleşik boş şablon', new Set(exams.values()));
      message('Önizleme hazır.');
      setStep(1);
      results.focus({ preventScroll: true });
      results.scrollIntoView({ block: 'start' });
    } catch (error) {
      if (request === revision) message(error.message, true);
    } finally {
      if (request === revision) preview.disabled = !canPreview();
    }
  });

  function download(blob, filename) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  exportButton.addEventListener('click', async () => {
    if (!prepared || exporting) return;
    const current = prepared;
    exporting = true;
    exportButton.disabled = true;
    downloadStatus.removeAttribute('data-error');
    downloadStatus.textContent = 'Excel hazırlanıyor…';
    try {
      const blob = await current.generate();
      if (prepared !== current) return;
      download(blob, current.filename);
      setStep(2);
      downloadStatus.textContent = 'İndirme başlatıldı. Güncel Excel’i tarayıcının İndirilenler listesinden açabilirsin.';
    } catch (error) {
      if (prepared === current) {
        downloadStatus.setAttribute('data-error', '');
        downloadStatus.textContent = 'Excel indirilemedi. ' + error.message;
      }
    } finally {
      exporting = false;
      exportButton.disabled = !prepared?.changes.length;
    }
  });
  renderReports(new Set());
  showReadiness();
  for (const control of [target, reportInput, reportDrop, targetPicker]) control.disabled = false;
  chooseTemplate.disabled = templateDownload.disabled = isMezunTransfer;
  setStep(0);
})();
