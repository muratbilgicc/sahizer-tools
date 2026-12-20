(function () {
  'use strict';

  const engine = window.SinifNetleriEngine;
  const get = id => document.getElementById(id);
  const target = get('target');
  const sourcePanel = get('source-panel');
  const targetCard = get('target-card');
  const reportInput = get('report');
  const reportDrop = get('report-drop');
  const trialsContainer = get('trials-container');
  const targetPicker = get('choose-target');
  const chooseTemplate = get('choose-template');
  const replaceTarget = get('replace-target');
  const templateDownload = get('download-template');
  const reportList = get('report-list');
  const preview = get('preview');
  const clearAllBtn = get('clear-all');
  const results = get('results');
  const exportButton = get('export');
  const overwriteWrap = get('overwrite-wrap');
  const overwriteCheckbox = get('overwrite-existing');
  const overwriteLabel = get('overwrite-label');
  const status = get('status');
  const statusStrip = get('status-strip');
  const errorBox = get('transfer-error');
  const downloadStatus = get('download-status');
  const previewSearch = get('preview-search');
  const toggleGuide = get('toggle-guide');
  const guideDrawer = get('guide-drawer');
  const workbookType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  const format = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const reports = { YKS: [], LGS: [] };
  const requestedTool = new URLSearchParams(window.location.search).get('sinav');
  const isMezunTransfer = requestedTool === '12-mezun';

  const tool = isMezunTransfer ? {
    kind: 'YKS',
    title: '12–Mezun YKS Aktarımı',
    description: 'K12.net birleşik raporunu ya da ayrı gelen 12. sınıf ve Mezun raporlarını kurum takip Excel’ine işle.',
    heading: '12–Mezun Sınav Raporları',
    help: 'Birleşik rapor veya ayrı gelen 12. sınıf ve Mezun raporları (.xlsx).'
  } : requestedTool === 'lgs' ? {
    kind: 'LGS',
    title: 'LGS Şube Netlerini Aktar',
    description: '8. sınıf şube gelişim raporundaki beş dersin netlerini takip Excel’indeki LGS sekmesine aktar.',
    heading: 'Kaynak LGS Raporu',
    help: 'K12.net 8. Sınıf Şube Gelişim Raporu (.xlsx).'
  } : requestedTool === 'yks' ? {
    kind: 'YKS',
    title: 'YKS Şube Netlerini Aktar',
    description: 'YKS raporlarındaki (12. sınıf ve Mezun) TYT ve AYT netlerini TM, MF, TYT ve TS sekmelerine aktar.',
    heading: 'Kaynak YKS Raporları',
    help: 'Genel İstatistikler sayfası bulunan bir veya iki YKS raporu (.xlsx).'
  } : null;

  const kinds = tool ? [tool.kind] : ['YKS', 'LGS'];
  const reportCount = () => kinds.reduce((total, kind) => total + reports[kind].length, 0);

  let targetMode = null;
  let targetFile = null;
  let loadingReports = false;
  let prepared = null;
  let revision = 0;
  let exporting = false;
  let activeSheetFilter = 'TÜMÜ';
  let searchQuery = '';
  let autoTimer = null;

  if (tool) {
    document.title = tool.title + ' · Sahizer';
    get('tool-title').textContent = tool.title;
    get('tool-description').textContent = tool.description;
    get('report-heading').textContent = tool.heading;
    get('report-help').textContent = tool.help;
    reportInput.multiple = tool.kind === 'YKS';
    document.querySelectorAll('.mode-pill').forEach(pill => pill.removeAttribute('aria-current'));
    const activePill = document.querySelector(`.mode-pill[data-tool="${requestedTool === 'yks' ? '12-mezun' : requestedTool}"]`);
    if (activePill) activePill.setAttribute('aria-current', 'true');
  }

  toggleGuide.addEventListener('click', () => {
    const open = guideDrawer.hidden;
    guideDrawer.hidden = !open;
    toggleGuide.setAttribute('aria-expanded', String(open));
  });

  function message(value, error = false) {
    status.textContent = error ? 'Dosyayı kontrol edip tekrar deneyebilirsin.' : value;
    get('error-message').textContent = error ? value : '';
    errorBox.hidden = !error;
  }

  function trialFieldsValid() {
    const fields = [...trialsContainer.querySelectorAll('input[type="number"]:enabled')];
    return fields.length > 0 && fields.every(input => input.validity.valid && input.value !== '');
  }

  function canPreview() {
    return !loadingReports && reportCount() > 0 && targetMode !== null && trialFieldsValid();
  }

  function updatePanelStates() {
    const count = reportCount();
    sourcePanel.classList.toggle('is-ready', count > 0 && trialFieldsValid());
    targetCard.classList.toggle('is-ready', targetMode !== null);
    statusStrip.classList.toggle('ready', canPreview());
    clearAllBtn.hidden = count === 0 && targetMode === null;
  }

  function invalidate(keepOverwrite = false) {
    revision++;
    clearTimeout(autoTimer);
    prepared = null;
    results.hidden = true;
    if (!keepOverwrite) {
      overwriteCheckbox.checked = false;
      overwriteWrap.hidden = true;
      activeSheetFilter = 'TÜMÜ';
      searchQuery = '';
      previewSearch.value = '';
    }
    downloadStatus.textContent = '';
    downloadStatus.removeAttribute('data-error');
    preview.disabled = !canPreview();
    updatePanelStates();
  }

  function scheduleAutoPreview() {
    clearTimeout(autoTimer);
    if (!canPreview()) return;
    autoTimer = setTimeout(() => runPreview(overwriteCheckbox.checked, false), 140);
  }

  function showReadiness() {
    updatePanelStates();
    if (!reportCount()) {
      message(tool?.kind === 'LGS' ? 'Başlamak için LGS sınav raporunu yükle.'
        : tool?.kind === 'YKS' ? 'Başlamak için 12–Mezun YKS raporunu yükle.'
          : 'Başlamak için K12.net sınav raporunu yükle.');
      return;
    }
    if (!targetMode) {
      message('Şimdi sağdan takip Excel’ini seç veya boş şablonla başla.');
    } else if (!trialFieldsValid()) {
      message('Sol karttan hedef deneme numarasını seç.');
    } else {
      message('Hazır — önizleme oluşturuluyor veya sağdaki butonla yenileyebilirsin.');
    }
  }

  function scopeMeta(kind, data) {
    if (kind === 'LGS') return { badge: 'LGS', scope: 'lgs', detail: `${data.classes.size} şube` };
    const s = engine.reportScope(data);
    if (s.onlyMzn) return { badge: 'Mezun YKS', scope: 'mezun', detail: `${s.countMzn} Mezun şubesi` };
    if (s.only12) return { badge: '12. Sınıf YKS', scope: '12', detail: `${s.count12} şube` };
    return { badge: '12–Mezun YKS', scope: 'mixed', detail: `${s.count12} adet 12. sınıf · ${s.countMzn} Mezun` };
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

  function buildTrialRow(session, labelText, initialValue, detectedNumber) {
    const block = document.createElement('div');
    block.className = 'trial';

    const row = document.createElement('div');
    row.className = 'trial-row';

    const label = document.createElement('label');
    label.className = 'trial-label';
    label.htmlFor = 'trial-' + session;
    label.textContent = labelText;

    const controls = document.createElement('div');
    controls.className = 'trial-controls';

    const quick = document.createElement('div');
    quick.className = 'trial-quick';

    const input = document.createElement('input');
    input.id = 'trial-' + session;
    input.name = session;
    input.type = 'number';
    input.min = '1';
    input.max = '30';
    input.step = '1';
    input.required = true;
    input.className = 'trial-input';
    input.placeholder = '#';
    if (initialValue !== null && initialValue !== '') input.value = initialValue;

    const syncChips = () => {
      const current = Number(input.value);
      quick.querySelectorAll('.trial-chip').forEach(chip => {
        chip.classList.toggle('active', Number(chip.dataset.val) === current);
      });
    };

    for (let n = 1; n <= 6; n++) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'trial-chip';
      chip.dataset.val = String(n);
      chip.textContent = String(n);
      chip.title = `${n}. deneme`;
      chip.addEventListener('click', () => {
        input.value = String(n);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      quick.append(chip);
    }

    input.addEventListener('input', syncChips);
    syncChips();

    controls.append(quick, input);
    row.append(label, controls);
    block.append(row);

    if (detectedNumber) {
      const hint = document.createElement('p');
      hint.className = 'trial-hint';
      hint.textContent = `Rapordan ${session} ${detectedNumber}. deneme algılandı.`;
      block.append(hint);
    }
    return { block, input, syncChips };
  }

  function renderTrialControls(values, separateAyt) {
    trialsContainer.replaceChildren();
    const hasReports = reportCount() > 0;
    trialsContainer.hidden = !hasReports;
    if (!hasReports) return;

    for (const kind of kinds) {
      const entries = reports[kind];
      if (!entries.length) continue;
      const data = combinedMeta(entries);
      const combinedYks = data.sessions.includes('TYT') && data.sessions.includes('AYT');

      for (const session of data.sessions) {
        if (isMezunTransfer && combinedYks && session === 'AYT') continue;
        const detected = data.numbers[session];
        const initial = values.get(session) ?? detected ?? (session === 'AYT' ? data.numbers.TYT : null) ?? null;
        const title = combinedYks && session === 'TYT'
          ? (reports.LGS.length ? 'YKS hedef deneme' : 'Hedef deneme satırı')
          : `Hedef ${session} denemesi`;

        const { block, input, syncChips } = buildTrialRow(session, title, initial, detected);

        if (combinedYks && session === 'AYT') {
          const separate = document.createElement('input');
          separate.type = 'checkbox';
          separate.id = 'separate-ayt';
          separate.checked = Boolean(separateAyt);
          const option = document.createElement('label');
          option.className = 'check-row';
          option.append(separate, 'AYT için farklı deneme satırı seç');
          const update = () => {
            input.disabled = block.hidden = !separate.checked;
            if (separate.checked && !input.value) {
              input.value = trialsContainer.querySelector('#trial-TYT')?.value || '';
              syncChips();
            }
          };
          separate.addEventListener('input', update);
          update();
          trialsContainer.append(option);
        }

        trialsContainer.append(block);
      }
    }
  }

  function renderReports(replaced) {
    const values = new Map([...trialsContainer.querySelectorAll('input[type="number"]')].map(input => [input.name, input.value]));
    const separateAyt = trialsContainer.querySelector('#separate-ayt')?.checked && !replaced.has('YKS');
    reportList.replaceChildren();

    for (const kind of kinds) {
      const entries = reports[kind];
      entries.forEach((entry, index) => {
        const row = get('report-row').content.cloneNode(true);
        const meta = scopeMeta(kind, entry.data);
        row.querySelector('strong').textContent = entry.file.name;
        const pill = row.querySelector('.scope-pill');
        pill.textContent = meta.badge;
        pill.dataset.scope = meta.scope;
        row.querySelector('.file-meta-text').textContent = meta.detail;
        const remove = row.querySelector('button');
        remove.setAttribute('aria-label', `${entry.file.name} raporunu kaldır`);
        remove.addEventListener('click', () => {
          if (loadingReports) return;
          reports[kind].splice(index, 1);
          renderReports(new Set());
          invalidate();
          showReadiness();
          scheduleAutoPreview();
          reportDrop.focus();
        });
        reportList.append(row);
      });
    }

    const preservedValues = new Map([...values].filter(([session]) => {
      const kind = session === 'LGS' ? 'LGS' : 'YKS';
      return !replaced.has(kind);
    }));
    renderTrialControls(preservedValues, separateAyt);

    const count = reportCount();
    reportDrop.classList.toggle('has-file', count > 0);
    if (tool?.kind === 'LGS') {
      get('report-title').textContent = count ? 'Raporu değiştir' : 'LGS raporunu seç veya sürükle';
      get('report-subtitle').textContent = count ? '' : '8. Sınıf Şube Gelişim Raporu (.xlsx)';
    } else if (tool?.kind === 'YKS') {
      get('report-title').textContent = count >= 2 ? 'Yeni dosya seçerek değiştir'
        : count === 1 ? '+ Tamamlayıcı rapor ekle (ör. Mezun / 12. sınıf)' : 'YKS raporlarını seç veya sürükle';
      get('report-subtitle').textContent = count ? '' : 'Tek birleşik dosya ya da 12. sınıf + Mezun birlikte';
    } else {
      get('report-title').textContent = count >= 3 ? 'Yeni dosya seçerek değiştir'
        : count > 0 ? '+ Tamamlayıcı YKS veya LGS raporu ekle' : 'Rapor dosyalarını seç veya sürükle';
      get('report-subtitle').textContent = count ? '' : '12. sınıf, Mezun ve LGS otomatik algılanır';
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
      message(tool?.kind === 'LGS' ? 'Bu ekranda tek bir LGS raporu seçebilirsin.'
        : tool?.kind === 'YKS' ? 'En fazla iki YKS raporu seçebilirsin (12. sınıf ve Mezun).'
          : 'En fazla iki YKS (12’ler + Mezun) ve bir LGS raporu ekleyebilirsin.', true);
      return;
    }
    window.SahizerDepo.setWorking(true);
    setLoading(true);
    invalidate();
    message(files.length === 1 ? 'Rapor inceleniyor…' : 'Raporlar inceleniyor…');
    try {
      const selected = await Promise.all(files.map(async file => {
        try {
          if (!/\.xlsx$/i.test(file.name)) throw new Error('Lütfen .xlsx uzantılı bir Excel raporu seç.');
          const data = await engine.readReport(await file.arrayBuffer());
          const kind = data.sessions.includes('LGS') ? 'LGS' : 'YKS';
          if (tool && kind !== tool.kind) {
            throw new Error(`Bu bir ${kind} raporu. Üstten “${kind === 'LGS' ? 'LGS' : '12–Mezun YKS'}” veya “Tümü” filtresini seç.`);
          }
          return [kind, { file, data }];
        } catch (error) {
          throw new Error(`${file.name} — ${error.message}`);
        }
      }));
      const byKind = { YKS: [], LGS: [] };
      for (const [kind, entry] of selected) byKind[kind].push(entry);
      if (byKind.LGS.length > 1) throw new Error('Birden fazla LGS raporu seçildi. Tek bir LGS raporu yükleyebilirsin.');
      if (byKind.YKS.length > 2) throw new Error('En fazla iki YKS raporu ekleyebilirsin (12. sınıf ve Mezun).');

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
      scheduleAutoPreview();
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
    sourcePanel.addEventListener(type, event => {
      event.preventDefault();
      const active = type === 'dragenter' || type === 'dragover';
      sourcePanel.classList.toggle('dragging', active);
      reportDrop.classList.toggle('dragging', active);
      if (type === 'drop' && event.dataTransfer?.files.length) chooseReports(Array.from(event.dataTransfer.files));
    });
  }

  function selectTarget(mode, file = null) {
    targetMode = mode;
    if (file) targetFile = file;
    const existing = mode === 'file';
    get('target-badge').textContent = existing ? 'Okulun takip dosyası' : 'Boş şablon';
    get('target-title').textContent = existing ? targetFile.name : 'Boş Sınıf Ders Netleri şablonu — indirilen dosyada okulun öğretmen ve şube bilgileri olmaz';
    window.SahizerDepo.setWorking(true);
    get('selected-target').hidden = false;
    targetPicker.setAttribute('aria-pressed', String(existing));
    chooseTemplate.setAttribute('aria-pressed', String(!existing));
    replaceTarget.hidden = !existing;
    invalidate();
    if (!loadingReports) {
      showReadiness();
      scheduleAutoPreview();
    }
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

  clearAllBtn.addEventListener('click', () => {
    window.SahizerDepo.setWorking(false);
    reports.YKS = [];
    reports.LGS = [];
    targetMode = null;
    targetFile = null;
    target.value = '';
    get('selected-target').hidden = true;
    replaceTarget.hidden = true;
    targetPicker.setAttribute('aria-pressed', 'false');
    chooseTemplate.setAttribute('aria-pressed', 'false');
    renderReports(new Set());
    invalidate();
    showReadiness();
  });

  trialsContainer.addEventListener('input', () => {
    invalidate();
    if (!loadingReports) {
      showReadiness();
      scheduleAutoPreview();
    }
  });

  function renderSection({ sheet, session, trial, subjects, changes }) {
    const classes = new Map();
    for (const { label, subject, value, replaced, previous } of changes) {
      if (searchQuery) {
        const normLabel = label.toLocaleLowerCase('tr-TR');
        if (!normLabel.includes(searchQuery) && !window.NetWorkbook.normalize(label).includes(window.NetWorkbook.normalize(searchQuery))) {
          continue;
        }
      }
      if (!classes.has(label)) classes.set(label, new Map());
      classes.get(label).set(subject, {
        text: format.format(Number(value)),
        replaced: Boolean(replaced),
        previous: previous !== undefined && previous !== null ? format.format(Number(previous)) : null
      });
    }
    if (!classes.size) return null;

    const section = document.createElement('section');
    section.className = 'sheet-card preview-group';
    section.dataset.sheet = sheet;

    const head = document.createElement('div');
    head.className = 'sheet-card-head';
    const heading = document.createElement('h3');
    heading.textContent = sheet === session ? `${session} · ${trial}. deneme` : `${sheet} · ${session} ${trial}. deneme`;
    const subCount = document.createElement('span');
    subCount.textContent = `${classes.size} şube · ${subjects.length} ders`;
    head.append(heading, subCount);

    const wrapper = document.createElement('div');
    wrapper.className = 'table-scroll';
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
    section.append(head, wrapper);
    return section;
  }

  function renderTables() {
    if (!prepared) return;
    const container = get('changes-table');
    const visibleSections = prepared.sections
      .filter(s => activeSheetFilter === 'TÜMÜ' || s.sheet === activeSheetFilter)
      .map(renderSection)
      .filter(Boolean);

    if (!visibleSections.length) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = searchQuery ? 'Aramana uygun şube bulunamadı.' : 'Bu sekmede yazılacak yeni net bulunmuyor.';
      container.replaceChildren(empty);
    } else {
      container.replaceChildren(...visibleSections);
    }
  }

  function renderSheetTabs(sections) {
    const nav = get('preview-nav');
    nav.replaceChildren();
    const bySheet = new Map();
    for (const sec of sections) {
      if (!bySheet.has(sec.sheet)) bySheet.set(sec.sheet, new Set());
      for (const c of sec.changes) bySheet.get(sec.sheet).add(c.label);
    }
    if (bySheet.size < 2) {
      nav.hidden = true;
      return;
    }
    nav.hidden = false;
    const allClasses = new Set(sections.flatMap(s => s.changes.map(c => c.label)));
    const items = [['TÜMÜ', 'Tümü', allClasses.size], ...[...bySheet].map(([sheet, set]) => [sheet, sheet, set.size])];

    for (const [key, label, count] of items) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.role = 'tab';
      btn.className = 'sheet-tab' + (activeSheetFilter === key ? ' active' : '');
      btn.setAttribute('aria-selected', String(activeSheetFilter === key));
      const badge = document.createElement('b');
      badge.textContent = String(count);
      btn.append(label + ' ', badge);
      btn.addEventListener('click', () => {
        activeSheetFilter = key;
        renderSheetTabs(sections);
        renderTables();
      });
      nav.append(btn);
    }
  }

  function render(data, targetName, trialNumbers, overwrite) {
    const classes = new Set(data.changes.map(({ label }) => label));
    const subjects = new Set(data.changes.map(({ subject }) => subject));
    const newCount = data.changes.length - (data.updated || 0);

    const pills = get('metric-pills');
    pills.replaceChildren();
    const addPill = (text, neutral = false) => {
      const span = document.createElement('span');
      span.className = 'metric-pill' + (neutral ? ' neutral' : '');
      span.textContent = text;
      pills.append(span);
    };
    addPill(`${classes.size} şube`);
    if (newCount) addPill(`${newCount} yeni net`);
    if (data.updated) addPill(`${data.updated} güncellenen net`);
    if (!newCount && !data.updated) addPill('0 yeni net', true);
    if (data.preserved) addPill(`${data.preserved} dolu hücre korundu`, true);
    if (data.rounded) addPill(`${data.rounded} mevcut net yuvarlandı`, true);

    get('summary').textContent = `Hedef: ${targetName} · ${subjects.size} ders sütunu eşleşti`;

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

    if (activeSheetFilter !== 'TÜMÜ' && !data.sections.some(s => s.sheet === activeSheetFilter)) {
      activeSheetFilter = 'TÜMÜ';
    }
    renderSheetTabs(data.sections);
    renderTables();

    const hasBlanks = data.sections.some(({ subjects: s, changes }) =>
      changes.length < s.length * new Set(changes.map(({ label }) => label)).size
    );
    const legendParts = [
      hasBlanks ? '— işaretli hücrelere yeni değer yazılmayacak.' : '',
      data.updated ? 'Sarı vurgulu hücreler mevcut deneme netinin üzerine yazılacak (eski değeri görmek için üzerine gel).' : ''
    ].filter(Boolean);
    get('preview-legend').textContent = legendParts.join(' ');
    get('preview-legend').hidden = !legendParts.length;

    get('export-label').textContent = trialNumbers.size === 1
      ? `${[...trialNumbers][0]}. Deneme Excel’ini İndir` : 'Güncel Excel’i İndir';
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
    const fields = trialsContainer.querySelectorAll('input[type="number"]:enabled');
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
      // Dosya adı her denemede uzamasın: okulun dosyası kendi adıyla iner.
      prepared = { ...data, title, filename: file ? file.name : 'SINIF DERS NETLERİ.xlsx' };
      render(prepared, file?.name || 'Yerleşik boş şablon', new Set(exams.values()), overwrite);
      message('Önizleme hazır. Sekmelerden kontrol edip Excel’i indirebilirsin.');
      if (scroll) {
        results.focus({ preventScroll: true });
        results.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    } catch (error) {
      if (request === revision) message(error.message, true);
    } finally {
      if (request === revision) {
        preview.disabled = !canPreview();
        updatePanelStates();
      }
    }
  }

  get('transfer').addEventListener('submit', event => {
    event.preventDefault();
    runPreview(overwriteCheckbox.checked, true);
  });

  overwriteCheckbox.addEventListener('change', () => {
    runPreview(overwriteCheckbox.checked, false);
  });

  previewSearch.addEventListener('input', () => {
    searchQuery = previewSearch.value.trim().toLocaleLowerCase('tr-TR');
    renderTables();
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

  // İndirilen dosyayı son takip dosyası olarak saklar ve Öğretmen Panosu'nu aynı dosyadan günceller.
  async function saveEverywhere(blob, filename) {
    const depo = window.SahizerDepo;
    const saved = await depo.putFile('takip', blob, filename);
    if (saved.unavailable) return `"${filename}" İndirilenler klasörüne kaydedildi.`;
    if (!saved.ok) return `"${filename}" indirildi, ancak sunucuya kaydedilemedi. Öğretmen Panosu'nu güncellemek için dosyayı panoda yükle.`;
    let pano = '';
    try {
      const dataset = window.OgretmenPanosuEngine.extract(await window.NetWorkbook.loadWorkbook(new Uint8Array(await blob.arrayBuffer())), filename);
      const res = await depo.putDataset(dataset);
      pano = res.ok ? ' Öğretmen Panosu da güncellendi.' : ' Öğretmen Panosu güncellenemedi; panoda dosyayı yükleyebilirsin.';
    } catch {
      pano = ' Dosyada öğretmen bilgisi olmadığı için Öğretmen Panosu güncellenmedi.';
    }
    depo.offerRecent(get('target-recent'), 'takip', file => selectTarget('file', file));
    return `"${filename}" indirildi ve son takip dosyası olarak kaydedildi.${pano}`;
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
      downloadStatus.textContent = `"${current.filename}" indirildi (${current.title}). Sunucuya kaydediliyor…`;
      downloadStatus.textContent = await saveEverywhere(blob, current.filename);
    } catch (error) {
      if (prepared === current) {
        downloadStatus.setAttribute('data-error', '');
        downloadStatus.textContent = 'Excel indirilemedi: ' + error.message;
      }
    } finally {
      exporting = false;
      exportButton.disabled = !prepared?.changes.length;
    }
  });

  renderReports(new Set());
  showReadiness();
  window.SahizerDepo.offerRecent(get('target-recent'), 'takip', file => selectTarget('file', file));
  for (const control of [target, reportInput, reportDrop, targetPicker, chooseTemplate, templateDownload]) {
    control.disabled = false;
  }
})();
