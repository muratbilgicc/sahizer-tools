/**
 * YKS Ders Tablosu — aktarım motoru.
 * Sınıf Ders Netleri takip dosyasındaki netleri YKS özet dosyasının Türkçe, Matematik, Sosyal ve Fen
 * sayfalarına yazar. Hedef dosyadaki sütunlar sabit değildir: 1. satırdaki ders başlıklarından ve
 * 2. satırdaki "N. DENEME" başlıklarından okunur; böylece dosyaya yeni deneme sütunu eklemek yeterlidir.
 * Excel dosyaları yalnızca tarayıcı belleğinde açılır.
 */
(function (root) {
  'use strict';
  const { AktarimHatasi, normalize, classKey, trialNumber, netString, loadWorkbook, patchSheetXml, exportWorkbook } = root.NetWorkbook;

  // Hedef sayfa → içindeki dersler (başlık yoksa bu sırayla varsayılır).
  const TARGET_SUBJECTS = {
    'TÜRKÇE': ['turkce'],
    'MATEMATİK': ['matematik', 'geometri'],
    'SOSYAL': ['tarih', 'cografya', 'felsefe'],
    'FEN': ['fizik', 'kimya', 'biyoloji'],
  };
  const SUBJECT_BY_HEADER = {
    TURKCE: 'turkce', MATEMATIK: 'matematik', GEOMETRI: 'geometri', TARIH: 'tarih', COGRAFYA: 'cografya',
    FELSEFE: 'felsefe', FIZIK: 'fizik', KIMYA: 'kimya', BIYOLOJI: 'biyoloji',
  };
  // Kaynak takip dosyasında her sayfanın ders sütun başlıkları (3. satır).
  const SOURCE_HEADERS = {
    MF: { turkce: 'TURKCE', matematik: 'MATEMATIK', geometri: 'GEOMETRI', fizik: 'FIZIK', kimya: 'KIMYA', biyoloji: 'BIYOLOJI' },
    TM: { turkce: 'TURKCE', matematik: 'MAT1', geometri: 'GEO', tarih: 'TARIH', cografya: 'COG', felsefe: 'FELSEFE' },
    TYT: { turkce: 'TURKCE', matematik: 'MAT1', geometri: 'GEO', tarih: 'TARIH', cografya: 'COG', felsefe: 'FELSEFE', fizik: 'FIZIK', kimya: 'KIMYA', biyoloji: 'BIYO' },
  };
  const SUBJECT_LABELS = {
    turkce: 'Türkçe', matematik: 'Matematik', geometri: 'Geometri', tarih: 'Tarih',
    cografya: 'Coğrafya', felsefe: 'Felsefe', fizik: 'Fizik', kimya: 'Kimya', biyoloji: 'Biyoloji',
  };
  const columnName = index => { let s = ''; for (let n = index; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + (n - 1) % 26) + s; return s; };

  /** Dosyanın türünü sayfa adlarından tanır: takip (MF/TM/TYT), yks (TÜRKÇE/FEN…) veya bilinmiyor. */
  function workbookKind(wb) {
    const names = new Set(Object.keys(wb.sheets).map(normalize));
    if (['MF', 'TM', 'TYT'].every(n => names.has(n))) return 'takip';
    if (Object.keys(TARGET_SUBJECTS).every(n => names.has(normalize(n)))) return 'yks';
    return 'bilinmiyor';
  }

  function buildSourceIndex(source) {
    const absent = Object.keys(SOURCE_HEADERS).filter(s => !source.sheets[s]);
    if (absent.length) throw new AktarimHatasi('Sınıf Ders Netleri dosyasında gerekli sayfalar eksik: ' + absent.join(', ') + '.');
    const records = new Map(), classSheet = new Map(), missingHeaders = [];
    for (const [sheetName, subjects] of Object.entries(SOURCE_HEADERS)) {
      const cells = source.sheets[sheetName].cells;
      const headings = new Map();
      for (let col = 3; col <= 40; col++) {
        const key = normalize(cells.get(columnName(col) + '3'));
        if (key && !headings.has(key)) headings.set(key, columnName(col));
      }
      const cols = new Map();
      for (const [subject, heading] of Object.entries(subjects)) {
        if (!headings.has(heading)) missingHeaders.push(sheetName + ' / ' + heading);
        else cols.set(subject, headings.get(heading));
      }
      let current = null;
      for (let row = 5; row < 5000; row++) {
        const c = cells.get('A' + row);
        if (c) { current = classKey(c); if (!classSheet.has(current)) classSheet.set(current, sheetName); }
        const trial = trialNumber(cells.get('B' + row));
        if (!current || trial === null) continue;
        for (const [subject, col] of cols) {
          const num = netString(cells.get(col + row));
          if (num === null) continue;
          const key = current + '|' + trial + '|' + subject;
          if (records.has(key) && Number(records.get(key)) !== Number(num))
            throw new AktarimHatasi(`Aynı şube, deneme ve ders için farklı netler var: ${current}, ${trial}. deneme, ${SUBJECT_LABELS[subject]}.`);
          records.set(key, num);
        }
      }
    }
    if (missingHeaders.length) throw new AktarimHatasi('Sınıf Ders Netleri dosyasının ders başlıkları beklenen yapıda değil: ' + missingHeaders.join(', ') + '.');
    const trials = new Set();
    for (const key of records.keys()) trials.add(Number(key.split('|')[1]));
    return { records, classSheet, trials };
  }

  /** Bir YKS sayfasındaki ders → [{col, n}] sütun haritası. */
  function detectColumns(sheet, cells) {
    const expected = TARGET_SUBJECTS[sheet];
    const map = new Map();
    let current = null, order = -1;
    for (let index = 2; index <= 60; index++) {
      const col = columnName(index);
      const header = SUBJECT_BY_HEADER[normalize(cells.get(col + '1'))];
      const n = trialNumber(cells.get(col + '2'));
      if (header && expected.includes(header)) { current = header; order = expected.indexOf(header); }
      if (n === null) continue;
      if (!current || (n === 1 && map.get(current)?.some(c => c.n === 1) && !header)) {
        // Başlık yoksa: sırayla bir sonraki ders.
        order += 1;
        current = expected[order];
        if (!current) break;
      }
      if (!map.has(current)) map.set(current, []);
      if (map.get(current).some(c => c.n === n)) throw new AktarimHatasi(`${sheet} sayfasında ${SUBJECT_LABELS[current]} için ${n}. deneme sütunu iki kez var.`);
      map.get(current).push({ col, n });
    }
    const missing = expected.filter(s => !map.has(s));
    if (missing.length) throw new AktarimHatasi(`${sheet} sayfasında ${missing.map(s => SUBJECT_LABELS[s]).join(', ')} deneme sütunları bulunamadı. 1. satırda ders adı, 2. satırda "1. DENEME" gibi başlıklar olmalı.`);
    return map;
  }

  function buildPreview(source, target, options = {}) {
    const overwrite = Boolean(options.overwrite);
    const { records, classSheet, trials: sourceTrials } = buildSourceIndex(source);
    const absent = Object.keys(TARGET_SUBJECTS).filter(s => !target.sheets[s]);
    if (absent.length) throw new AktarimHatasi('YKS dosyasında eksik sayfa var: ' + absent.join(', ') + '.');
    const patches = new Map(), rows = [], matched = new Set(), targetClasses = new Set(), allTrials = new Set();
    const perSheet = {};
    let filled = 0, updated = 0, preserved = 0, empty = 0, differing = 0, missingTrialColumns = new Set();
    for (const [sheet, subjects] of Object.entries(TARGET_SUBJECTS)) {
      const item = target.sheets[sheet], cells = item.cells;
      if (normalize(cells.get('A2')) !== 'SINIFLAR') throw new AktarimHatasi(`${sheet} sayfasında A2 hücresi "SINIFLAR" olmalı.`);
      const columns = detectColumns(sheet, cells);
      const updates = new Map();
      let sheetFilled = 0, sheetSlots = 0, sheetRows = 0;
      const classRows = [];
      for (let r = 3; r < 300; r++) if (cells.get('A' + r)) classRows.push([r, classKey(cells.get('A' + r)), String(cells.get('A' + r)).trim()]);
      if (!classRows.length) throw new AktarimHatasi(`${sheet} sayfasında şube satırı bulunamadı.`);
      for (const subject of subjects) {
        const have = new Set(columns.get(subject).map(c => c.n));
        for (const t of sourceTrials) if (!have.has(t)) missingTrialColumns.add(`${sheet} / ${SUBJECT_LABELS[subject]} ${t}. deneme`);
      }
      for (const [r, cls, label] of classRows) {
        targetClasses.add(cls);
        const category = classSheet.get(cls) || null;
        if (category) matched.add(cls);
        for (const subject of subjects) {
          const valid = Boolean(category && SOURCE_HEADERS[category] && subject in SOURCE_HEADERS[category]);
          if (!valid) {
            // Eşleşmeyen şube–ders: hücrelere dokunulmaz, doluysa korunan sayılır.
            for (const { col } of columns.get(subject)) if (item.occupied.has(col + r)) preserved++;
            continue;
          }
          const trials = [];
          for (const { col, n } of columns.get(subject)) {
            allTrials.add(n);
            const cell = col + r, previous = cells.get(cell) ?? '';
            const occupied = item.occupied.has(cell);
            const sourceValue = records.get(cls + '|' + n + '|' + subject) ?? null;
            const differs = occupied && sourceValue !== null && netString(previous) !== null && Number(netString(previous)) !== Number(sourceValue);
            if (differs) differing++;
            let status;
            if (!occupied && sourceValue !== null) { updates.set(cell, sourceValue); filled++; sheetFilled++; status = 'yeni'; }
            else if (differs && overwrite) { updates.set(cell, sourceValue); updated++; sheetFilled++; status = 'guncellendi'; }
            else if (occupied) { preserved++; status = differs ? 'farkli' : 'korundu'; }
            else { empty++; status = 'bos'; }
            sheetSlots++;
            trials.push({ n, value: status === 'yeni' || status === 'guncellendi' ? sourceValue : occupied ? previous : null, previous, source: sourceValue, status, cell });
          }
          sheetRows++;
          rows.push({ sheet, className: label, classKey: cls, subject: SUBJECT_LABELS[subject], subjectKey: subject, sourceSheet: category, trials });
        }
      }
      perSheet[sheet] = { filled: sheetFilled, slots: sheetSlots, rows: sheetRows };
      if (updates.size) patches.set(item.path, patchSheetXml(item.xml, updates, sheet));
    }
    if (!filled && !preserved && !updated) throw new AktarimHatasi('Aktarılabilecek net bulunamadı. Sol karta Sınıf Ders Netleri takip dosyasını seçtiğinden emin ol.');
    return {
      patches, rows,
      summary: {
        filled, updated, preserved, empty, differing,
        trials: Array.from(allTrials).sort((a, b) => a - b),
        sourceTrials: Array.from(sourceTrials).sort((a, b) => a - b),
        missingTrialColumns: Array.from(missingTrialColumns),
        matchedClasses: matched.size, totalClasses: targetClasses.size, sheetStats: perSheet,
        notInSource: Array.from(targetClasses).filter(c => !classSheet.has(c)).sort(),
        notInTarget: Array.from(classSheet.keys()).filter(c => !targetClasses.has(c) && classSheet.get(c) !== 'TS').sort(),
      },
    };
  }

  /**
   * Kaynak ve hedef dosyayı açar, ters seçildiyse yer değiştirir ve önizlemeyi hazırlar.
   * @returns {{rows, summary, swapped, usedTemplate, generate: () => Promise<Blob>}}
   */
  async function prepare(sourceBytes, targetBytes, options = {}) {
    let [source, target] = await Promise.all([loadWorkbook(sourceBytes), loadWorkbook(targetBytes || templateBytes())]);
    let swapped = false;
    const sk = workbookKind(source), tk = workbookKind(target);
    if (sk === 'yks' && tk === 'takip') { [source, target] = [target, source]; swapped = true; }
    else if (sk === 'yks') throw new AktarimHatasi('Sol karta YKS özet dosyası seçilmiş. Solda Sınıf Ders Netleri takip dosyası (MF, TM, TYT sayfaları), sağda YKS dosyası olmalı.');
    else if (sk !== 'takip') throw new AktarimHatasi('Sol karttaki dosya Sınıf Ders Netleri takip dosyası değil: MF, TM ve TYT sayfaları bulunamadı.');
    else if (targetBytes && tk === 'takip') throw new AktarimHatasi('Sağ karta da Sınıf Ders Netleri takip dosyası seçilmiş. Sağda YKS özet dosyası (Türkçe, Matematik, Sosyal, Fen sayfaları) olmalı.');
    const data = buildPreview(source, target, options);
    return { ...data, swapped, usedTemplate: !targetBytes, generate: () => exportWorkbook(target, data.patches) };
  }

  function templateBytes() {
    const b64 = root.YKS_TEMPLATE_BASE64;
    if (!b64) throw new AktarimHatasi('YKS şablonu uygulamaya yüklenemedi.');
    const binary = atob(b64), bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }

  root.YKSNetEngine = { prepare, templateBytes, normalize, workbookKind, AktarimHatasi, TARGET_SUBJECTS, SUBJECT_LABELS };
})(typeof window !== 'undefined' ? window : globalThis);
