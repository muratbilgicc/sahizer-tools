(function () {
  'use strict';

  const engine = window.SinifNetleriEngine;
  const get = id => document.getElementById(id);
  const target = get('target');
  const targetCard = get('target-card');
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
  const overwriteWrap = get('overwrite-wrap');
  const overwriteCheckbox = get('overwrite-existing');
  const overwriteLabel = get('overwrite-label');
  const status = get('status');
  const errorBox = get('transfer-error');
  const workbookType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  const downloadStatus = get('download-status');
  const format = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const reports = { YKS: [], LGS: [] };
  const requestedTool = new URLSearchParams(window.location.search).get('sinav');
  const isMezunTransfer = requestedTool === '12-mezun';
  const tool = isMezunTransfer ? {
    kind: 'YKS',
    title: '12–Mezun YKS Aktarımı',
    description: 'K12.net’ten aldığın tek birleşik raporu ya da ayrı gelen 12. sınıf ve Mezun raporlarını yükle; TYT ve AYT netlerini kurum dosyasının TM, MF, TYT ve TS sekmelerinde seçtiğin denemeye yaz.',
    heading: '12-Mezun Şube Gelişim Raporu',
    help: 'K12.net’ten indirdiğin ham Excel dosyası (ayrı geliyorsa 12’ler ve Mezunlar birlikte seçilebilir).',
    guideSource: '12-MEZUN ŞUBE GELİŞİM RAPORU.xlsx dosyasını yükle. Mezunlar ayrı rapordaysa ikinci dosyayı da ekleyebilirsin; gereksiz sütunları silmen gerekmez.',
    guideTrial: 'Kurumun Sınıf Ders Netleri Excel’ini seç veya boş şablonla başla. Hedef deneme numarasını gir; TYT ve AYT netleri seçtiğin aynı satıra gider.',
    guideExample: '12 TS-A → TS → 4. deneme. 12’ler ve Mezunlar ayrı rapordaysa iki dosya otomatik birleştirilir.'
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
    description: 'Tek YKS raporundan ya da ayrı gelen 12. sınıf ve Mezun raporlarından TM, MF, TYT ve TS (Sözel) şube netlerini Sınıf Ders Netleri dosyasına aktar.',
    heading: 'Kaynak YKS raporları',
    help: 'Genel İstatistikler sayfası olan YKS raporu (.xlsx). Ayrı geliyorsa iki dosya ekleyebilirsin.',
    guideSource: 'K12.net’ten indirdiğin YKS şube gelişim raporunu seç. 12. sınıf ve Mezunlar ayrı dosyalardaysa ikisini birlikte ekleyebilirsin.',
    guideTrial: 'Sınıf Ders Netleri Excel’ini seç ve hedef deneme numarasını gir. TYT ve AYT aynı satıra yazılır. Gerekirse AYT için ayrı bir satır seç.',
    guideExample: '12 TS-A → TS sekmesi → 4. deneme. TYT Felsefe ve AYT Felsefe Grubu ayrı sütunlara gider.'
  } : null;
  const kinds = tool ? [tool.kind] : ['YKS', 'LGS'];
  const reportCount = () => kinds.reduce((total, kind) => total + reports[kind].length, 0);
  let targetMode = null;
  let targetFile = null;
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
    reportInput.multiple = tool.kind === 'YKS';
    document.querySelector('[data-tool="combined"]').removeAttribute('aria-current');
    const navLink = document.querySelector(`[data-tool="${requestedTool}"]`)
      || document.querySelector('[data-tool="12-mezun"]');
    if (navLink) navLink.setAttribute('aria-current', 'page');
  }
  if (isMezunTransfer) {
    get('target-help').textContent = 'Dört YKS sekmesini içeren mevcut takip dosyanı yükle veya boş şablonla başla.';
    get('target-picker-label').textContent = 'Sınıf Ders Netleri dosyasını seç';
    get('target-picker-hint').textContent = 'Kurumda kullandığın .xlsx dosyasını seç veya bu karta sürükle.';
    get('guide-preview').textContent = 'TM, MF, TYT ve TS sekmelerine göz at. Uyarıları kontrol et. Excel’i indirip tarayıcının İndirilenler listesinden aç.';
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
    return !loadingReports && reportCount() > 0 && targetMode !== null && trialFieldsValid();
  }

  function trialFieldsValid() {
    return [...reportList.querySelectorAll('input[type="number"]:enabled')].every(input => input.validity.valid);
  }

  function invalidate(keepOverwrite = false) {
    revision++;
    prepared = null;
    results.hidden = true;
    if (!keepOverwrite) {
      overwriteCheckbox.checked = false;
      overwriteWrap.hidden = true;
    }
    downloadStatus.textContent = '';
    downloadStatus.removeAttribute('data-error');
    preview.disabled = !canPreview();
    setStep(0);
  }

  function showReadiness() {
    if (!reportCount()) {
      message(isMezunTransfer ? 'Önce 12-Mezun Şube Gelişim Raporu’nu seç.'
        : tool ? `Başlamak için ${tool.kind} raporunu seç.` : 'Başlamak için bir YKS veya LGS raporu seç.');
      return;
    }
    if (!targetMode) {
      message('Sınıf Ders Netleri dosyanı seç, sürükle veya boş şablonla başla.');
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
        hint.textContent = 'TYT ve AYT netleri seçtiğin bu deneme satırına birlikte işlenir.';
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

  function scopeTag(kind, data) {
    if (kind === 'LGS') return `LGS · ${data.classes.size} şube`;
    const scope = engine.reportScope(data);
    if (scope.onlyMzn) return `Mezun YKS · ${scope.countMzn} Mezun şubesi`;
    if (scope.only12) return `12. Sınıf YKS · ${scope.count12} adet 12. sınıf`;
    return `12–Mezun YKS · ${scope.count12} adet 12. sınıf · ${scope.countMzn} Mezun`;
  }

  function combinedMeta(entries) {
    const sessions = [];
    const numbers = {};
    for (const { data } of entries) {
      for (const session of data.sessions) {
        if (!sessions.includes(session)) sessions.push(session);
        if (numbers[session] === undefined && data.numbers[session]) numbers[session] = data.numbers[session];
      }
    }
    return { sessions, numbers };
  }

  function renderReports(replaced) {
    const values = new Map([...reportList.querySelectorAll('input[type="number"]')].map(input => [input.name, input.value]));
    const separateAyt = reportList.querySelector('#separate-ayt')?.checked && !replaced.has('YKS');
    reportList.replaceChildren();
    for (const kind of kinds) {
      const entries = reports[kind];
      if (!entries.length) continue;
      entries.forEach((entry, index) => {
        const row = get('report-row').content.cloneNode(true);
        row.querySelector('strong').textContent = entry.file.name;
        row.querySelector('small').textContent = scopeTag(kind, entry.data);
        const remove = row.querySelector('button');
        remove.setAttribute('aria-label', `${entry.file.name} raporunu kaldır`);
        remove.addEventListener('click', () => {
          if (loadingReports) return;
          reports[kind].splice(index, 1);
          renderReports(new Set());
          invalidate();
          showReadiness();
          reportDrop.focus();
        });
        if (index === entries.length - 1) {
          appendTrialInputs(row.querySelector('.report-trials'), combinedMeta(entries), replaced.has(kind) ? new Map() : values, separateAyt);
        }
        reportList.append(row);
      });
    }
    const count = reportCount();
    reportDrop.classList.toggle('has-file', count > 0);
    if (tool?.kind === 'LGS') {
      get('report-title').textContent = count ? 'Raporu değiştir' : 'Dosyaya göz at';
      get('report-subtitle').textContent = 'veya Excel dosyasını buraya sürükle';
    } else if (tool?.kind === 'YKS') {
      get('report-title').textContent = count >= 2 ? 'İki YKS raporu seçili'
        : count === 1 ? 'Tamamlayıcı rapor ekle (isteğe bağlı)' : 'Dosyalara göz at';
      get('report-subtitle').textContent = count >= 2 ? 'Değiştirmek için yeni dosya sürükle veya seç'
        : count === 1 ? 'ayrı gelen Mezun veya 12. sınıf raporu varsa buraya ekle'
          : 'veya 12. sınıf ve Mezun Excel dosyalarını buraya sürükle';
    } else {
      get('report-title').textContent = count >= 3 ? 'Raporlar seçili'
        : count > 0 ? 'Başka rapor ekle' : 'Dosyalara göz at';
      get('report-subtitle').textContent = count >= 3 ? 'Değiştirmek için yükle veya sürükle'
        : 'YKS (12’ler / Mezun) ve LGS dosyalarını buraya sürükle';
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
    const maxFiles = tool?.kind === 'LGS' ? 1 : tool?.kind === 'YKS' ? 2 : 3;
    if (files.length > maxFiles) {
      message(tool?.kind === 'LGS' ? 'Bu ekranda bir LGS raporu seçebilirsin.'
        : tool?.kind === 'YKS' ? 'En fazla iki YKS raporu seçebilirsin (ör. 12. sınıf ve Mezun).'
          : 'En fazla iki YKS (12’ler + Mezun) ve bir LGS raporu ekleyebilirsin.', true);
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
      const byKind = { YKS: [], LGS: [] };
      for (const [kind, entry] of selected) byKind[kind].push(entry);
      if (byKind.LGS.length > 1) throw new Error('Birden fazla LGS raporu seçildi. Tek bir LGS raporu ekleyebilirsin.');
      if (byKind.YKS.length > 2) throw new Error('En fazla iki YKS raporu ekleyebilirsin (ör. 12. sınıf ve Mezun).');
      const replaced = new Set();
      if (byKind.LGS.length) {
        reports.LGS = byKind.LGS;
        replaced.add('LGS');
      }
      if (byKind.YKS.length === 2) {
        reports.YKS = byKind.YKS;
        replaced.add('YKS');
      } else if (byKind.YKS.length === 1) {
        const entry = byKind.YKS[0];
        const sameName = reports.YKS.findIndex(item => item.file.name === entry.file.name);
        if (sameName >= 0) {
          reports.YKS[sameName] = entry;
        } else if (reports.YKS.length < 2) {
          reports.YKS.push(entry);
        } else {
          const incoming = engine.reportScope(entry.data);
          const sameScope = reports.YKS.findIndex(item => {
            const s = engine.reportScope(item.data);
            return (incoming.onlyMzn && s.onlyMzn) || (incoming.only12 && s.only12);
          });
          reports.YKS[sameScope >= 0 ? sameScope : reports.YKS.length - 1] = entry;
        }
        if (reports.YKS.length === 1) replaced.add('YKS');
      }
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

  function selectTarget(mode, file = null) {
    targetMode = mode;
    if (file) targetFile = file;
    const existing = mode === 'file';
    get('target-title').textContent = existing ? targetFile.name : 'Yerleşik boş şablon';
    get('selected-target').hidden = false;
    targetPicker.setAttribute('aria-pressed', String(existing));
    chooseTemplate.setAttribute('aria-pressed', String(!existing));
    replaceTarget.hidden = !existing;
    invalidate();
    if (!loadingReports) showReadiness();
  }

  targetPicker.addEventListener('click', () => {
    if (targetFile) selectTarget('file');
    else target.click();
  });
  replaceTarget.addEventListener('click', () => target.click());
  chooseTemplate.addEventListener('click', () => selectTarget('template'));
  target.addEventListener('change', () => {
    if (target.files[0]) selectTarget('file', target.files[0]);
  });
  for (const type of ['dragenter', 'dragover', 'dragleave', 'drop']) {
    targetCard.addEventListener(type, event => {
      event.preventDefault();
      targetCard.classList.toggle('dragging', type === 'dragenter' || type === 'dragover');
      if (type === 'drop' && event.dataTransfer?.files.length) {
        const dropped = event.dataTransfer.files[0];
        if (!/\.xlsx$/i.test(dropped.name)) {
          message('Lütfen .xlsx uzantılı bir takip dosyası seç.', true);
          return;
        }
        selectTarget('file', dropped);
      }
    });
  }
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
    ['Şube', ...subjects].forEach((subject, idx) => {
      const header = document.createElement('th');
      header.scope = 'col';
      if (idx > 0) header.className = 'num-col';
      header.textContent = subject;
      headers.append(header);
    });

    const classes = new Map();
    for (const { label, subject, value, replaced, previous } of changes) {
      if (!classes.has(label)) classes.set(label, new Map());
      classes.get(label).set(subject, {
        text: format.format(Number(value)),
        replaced: Boolean(replaced),
        previous: previous !== undefined && previous !== null ? format.format(Number(previous)) : null
      });
    }
    const body = table.createTBody();
    for (const [label, nets] of classes) {
      const row = body.insertRow();
      const header = document.createElement('th');
      header.scope = 'row';
      header.textContent = label.trim();
      row.append(header);
      for (const subject of subjects) {
        const cell = row.insertCell();
        const entry = nets.get(subject);
        cell.className = 'num-col';
        if (!entry) {
          cell.textContent = '—';
          cell.classList.add('net-blank');
        } else {
          cell.textContent = entry.text;
          if (entry.replaced) {
            cell.classList.add('net-updated');
            cell.title = entry.previous ? `Eski: ${entry.previous} → Yeni: ${entry.text}` : `Güncellenen net: ${entry.text}`;
          }
        }
      }
    }
    wrapper.append(table);
    section.append(heading, wrapper);
    return section;
  }

  function render(data, targetName, trialNumbers, overwrite) {
    const classes = new Set(data.changes.map(({ label }) => label));
    const subjects = new Set(data.changes.map(({ subject }) => subject));
    const newCount = data.changes.length - (data.updated || 0);
    const summaryParts = [`${classes.size} şube`, `${subjects.size} ders`];
    if (newCount) summaryParts.push(`${newCount} yeni net`);
    if (data.updated) summaryParts.push(`${data.updated} güncellenen net`);
    if (!newCount && !data.updated) summaryParts.push('0 yeni net');
    get('summary').textContent = summaryParts.join(' · ');
    get('preview-target').textContent = 'Hedef dosya · ' + targetName;
    const counts = [
      data.preserved ? `${data.preserved} dolu hücre korunacak` : '',
      data.rounded ? `${data.rounded} mevcut net 2 basamağa yuvarlanacak` : '',
      data.empty ? `${data.empty} kaynak neti eksik` : ''
    ].filter(Boolean).join(' · ');
    get('preview-counts').textContent = counts;
    get('preview-counts').hidden = !counts;

    const showOverwrite = overwrite ? data.updated > 0 : data.overwritable > 0;
    overwriteWrap.hidden = !showOverwrite;
    if (showOverwrite) {
      overwriteLabel.textContent = overwrite
        ? `Bu rapordaki şubelerin mevcut deneme netleri güncelleniyor (${data.updated} hücre)`
        : `Bu rapordaki şubelerin mevcut deneme netlerini güncelle (${data.overwritable} hücre)`;
    }

    const warnings = get('warnings');
    warnings.replaceChildren();
    for (const note of data.resolutions || []) {
      const item = document.createElement('li');
      item.textContent = note;
      warnings.append(item);
    }
    for (const { group, missing, total } of data.missingGroups || []) {
      const item = document.createElement('li');
      item.textContent = `Takip dosyasındaki ${missing}/${total} ${group} şubesi bu raporda yok. Ayrı bir ${group} raporu varsa yukarıya ekleyebilirsin.`;
      warnings.append(item);
    }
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
    const hasBlanks = data.sections.some(({ subjects, changes }) =>
      changes.length < subjects.length * new Set(changes.map(({ label }) => label)).size
    );
    const legendParts = [
      hasBlanks ? '— işaretli hücrelere yeni değer yazılmayacak.' : '',
      data.updated ? 'Vurgulu hücreler mevcut deneme netinin üzerine yazılacak (eski değeri görmek için üzerine gel).' : ''
    ].filter(Boolean);
    get('preview-legend').textContent = legendParts.join(' ');
    get('preview-legend').hidden = !legendParts.length;
    get('export-label').textContent = trialNumbers.size === 1
      ? `${[...trialNumbers][0]}. deneme Excel’ini indir` : 'Denemelerin Excel’ini indir';
    if (!data.changes.length) downloadStatus.textContent = 'Bu seçimde doldurulacak boş hücre bulunamadı.';
    get('download-actions').hidden = !data.changes.length;
    get('export-filename').textContent = data.changes.length ? data.filename : '';
    exportButton.disabled = exporting || !data.changes.length;
    results.hidden = false;
  }

  async function runPreview(overwrite = false, scroll = true) {
    if (!canPreview()) return;
    invalidate(overwrite);
    const request = revision;
    const currentReports = kinds.flatMap(kind => reports[kind].map(entry => entry.data));
    const fields = reportList.querySelectorAll('input[type="number"]:enabled');
    const selected = Object.fromEntries([...fields].map(input => [input.name, input.valueAsNumber]));
    if (selected.AYT === undefined && currentReports.some(report => report.sessions.includes('AYT'))) selected.AYT = selected.TYT;
    preview.disabled = true;
    message('Önizleme hazırlanıyor…');
    try {
      const file = targetMode === 'file' ? targetFile : null;
      if (file && !/\.xlsx$/i.test(file.name)) throw new Error('Lütfen .xlsx uzantılı bir takip dosyası seç.');
      const targetBytes = file ? await file.arrayBuffer() : window.SinifNetleriTemplate();
      const data = await engine.prepare(targetBytes, currentReports, selected, { overwrite });
      if (request !== revision) return;
      const exams = new Map(data.sections.map(({ session, trial }) => [session, trial]));
      const title = [...exams].map(([session, trial]) => `${session} ${trial}. Deneme`).join(' + ');
      const baseName = file ? file.name.replace(/\.xlsx$/i, '') : 'SINIF DERS NETLERİ';
      prepared = { ...data, filename: `${baseName} - ${title}.xlsx` };
      render(prepared, file?.name || 'Yerleşik boş şablon', new Set(exams.values()), overwrite);
      message('Önizleme hazır.');
      setStep(1);
      if (scroll) {
        results.focus({ preventScroll: true });
        results.scrollIntoView({ block: 'start' });
      }
    } catch (error) {
      if (request === revision) message(error.message, true);
    } finally {
      if (request === revision) preview.disabled = !canPreview();
    }
  }

  get('transfer').addEventListener('submit', event => {
    event.preventDefault();
    runPreview(false, true);
  });

  overwriteCheckbox.addEventListener('change', () => {
    runPreview(overwriteCheckbox.checked, false);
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
  for (const control of [target, reportInput, reportDrop, targetPicker, chooseTemplate, templateDownload]) control.disabled = false;
  setStep(0);
})();
