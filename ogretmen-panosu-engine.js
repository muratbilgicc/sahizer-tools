// Öğretmen Başarı Panosu — Sınıf Ders Netleri Excel'inden öğretmen bazlı veriyi çıkarır ve hesaplar.
// Tarayıcıda çalışır; Excel okuma NetWorkbook.loadWorkbook (workbook.js) ile yapılır.
(function (root) {
  'use strict';

  // Atamadaki ders adı -> nets tablosundaki sütun başlıkları (sayfa başına).
  const SUBJECT_COLUMNS = {
    TM: { 'MATEMATİK': ['MAT 1'], 'MATEMATİK2': ['MAT 2'], 'GEOMETRİ': ['GEO', 'GEO 2'], 'TÜRKÇE': ['TÜRKÇE'],
      'EDEBİYAT': ['EDEBİYAT'], 'COĞRAFYA': ['COĞ', 'COĞ 1'], 'TARİH': ['TARİH', 'TAR 1'], 'FELSEFE': ['FELSEFE'] },
    MF: { 'MATEMATİK': ['MATEMATİK'], 'MATEMATİK2': ['MAT 2'], 'GEOMETRİ': ['GEOMETRİ', 'GEO 2'],
      'FİZİK': ['FİZİK', 'FİZİK 2'], 'KİMYA': ['KİMYA', 'KİMYA 2'], 'BİYOLOJİ': ['BİYOLOJİ', 'BİYO 2'], 'TÜRKÇE': ['TÜRKÇE'] },
    TS: { 'MATEMATİK': ['MAT 1'], 'TÜRKÇE': ['TÜRKÇE'], 'EDEBİYAT': ['EDEBİYAT'], 'COĞRAFYA': ['COĞ', 'COĞ 1', 'COĞ 2'],
      'TARİH': ['TARİH', 'TAR 1', 'TAR 2'], 'FELSEFE': ['FELSEFE', 'FEL GRU.'] },
    TYT: { 'MATEMATİK': ['MAT 1'], 'GEOMETRİ': ['GEO'], 'FİZİK': ['FİZİK'], 'KİMYA': ['KİMYA'], 'BİYOLOJİ': ['BİYO'],
      'TÜRKÇE': ['TÜRKÇE'], 'COĞRAFYA': ['COĞ'], 'TARİH': ['TARİH'], 'FELSEFE': ['FELSEFE'] },
    LGS: { 'MATEMATİK': ['MAT'], 'TÜRKÇE': ['TÜRKÇE'], 'SOSYAL BİLGİLER': ['İNK. TARİH'], 'İNGİLİZCE': ['İNG.'], 'FEN BİLGİSİ': ['FEN BİL.'] },
  };
  // Sütun başlığı -> okunur ders adı.
  const COLUMN_LABELS = {
    'TÜRKÇE': 'Türkçe', 'TARİH': 'Tarih', 'COĞ': 'Coğrafya', 'FELSEFE': 'Felsefe', 'MAT 1': 'Matematik', 'GEO': 'Geometri',
    'MAT 2': 'Matematik', 'GEO 2': 'Geometri', 'EDEBİYAT': 'Edebiyat', 'TAR 1': 'Tarih-1', 'COĞ 1': 'Coğrafya-1',
    'TAR 2': 'Tarih-2', 'COĞ 2': 'Coğrafya-2', 'FEL GRU.': 'Felsefe Grubu', 'MATEMATİK': 'Matematik', 'GEOMETRİ': 'Geometri',
    'FİZİK': 'Fizik', 'KİMYA': 'Kimya', 'BİYOLOJİ': 'Biyoloji', 'BİYO': 'Biyoloji', 'FİZİK 2': 'Fizik', 'KİMYA 2': 'Kimya',
    'BİYO 2': 'Biyoloji', 'MAT': 'Matematik', 'FEN BİL.': 'Fen Bilimleri', 'İNK. TARİH': 'İnkılap Tarihi', 'İNG.': 'İngilizce',
  };
  // Okunur ders adı -> branş.
  const BRANCH = {
    'Matematik': 'Matematik', 'Geometri': 'Matematik', 'Türkçe': 'Türk Dili ve Edebiyatı', 'Edebiyat': 'Türk Dili ve Edebiyatı',
    'Tarih': 'Tarih', 'Tarih-1': 'Tarih', 'Tarih-2': 'Tarih', 'İnkılap Tarihi': 'Tarih', 'Coğrafya': 'Coğrafya',
    'Coğrafya-1': 'Coğrafya', 'Coğrafya-2': 'Coğrafya', 'Felsefe': 'Felsefe', 'Felsefe Grubu': 'Felsefe',
    'Fizik': 'Fizik', 'Kimya': 'Kimya', 'Biyoloji': 'Biyoloji', 'Fen Bilimleri': 'Fen Bilimleri', 'İngilizce': 'İngilizce',
  };
  // Varsayılan soru sayıları (ÖSYM/MEB güncel formatı). Matematik–Geometri ayrımı yaklaşık değerdir; ekrandan düzenlenebilir.
  const DEFAULT_QUESTIONS = {
    'TYT|Türkçe': 40, 'TYT|Tarih': 5, 'TYT|Coğrafya': 5, 'TYT|Felsefe': 5, 'TYT|Matematik': 30, 'TYT|Geometri': 10,
    'TYT|Fizik': 7, 'TYT|Kimya': 7, 'TYT|Biyoloji': 6,
    'AYT|Matematik': 30, 'AYT|Geometri': 10, 'AYT|Edebiyat': 24, 'AYT|Tarih-1': 10, 'AYT|Coğrafya-1': 6,
    'AYT|Tarih-2': 11, 'AYT|Coğrafya-2': 11, 'AYT|Felsefe Grubu': 12, 'AYT|Fizik': 14, 'AYT|Kimya': 13, 'AYT|Biyoloji': 13,
    'LGS|Türkçe': 20, 'LGS|Matematik': 20, 'LGS|Fen Bilimleri': 20, 'LGS|İnkılap Tarihi': 10, 'LGS|İngilizce': 10,
  };
  const SHEET_NAMES = { TYT: 'TYT şubeleri', TM: 'Eşit Ağırlık (TM)', MF: 'Sayısal (MF)', TS: 'Sözel (TS)', LGS: 'LGS (8. sınıf)' };
  const SHEET_ORDER = ['TYT', 'TM', 'MF', 'TS', 'LGS'];

  const clean = value => String(value ?? '').replace(/\s+/g, ' ').trim();
  const upper = value => clean(value).toLocaleUpperCase('tr');
  // Arama için: Türkçe karakterleri sadeleştir, boşluk/noktalama yok say.
  const fold = value => String(value ?? '').toLocaleLowerCase('tr')
    .replace(/ı/g, 'i').replace(/ğ/g, 'g').replace(/ü/g, 'u').replace(/ş/g, 's').replace(/ö/g, 'o').replace(/ç/g, 'c')
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
  const titleCase = name => clean(name).toLocaleLowerCase('tr').split(' ')
    .map(word => word.charAt(0).toLocaleUpperCase('tr') + word.slice(1)).join(' ');
  const colNumber = letters => Array.from(letters).reduce((sum, ch) => sum * 26 + ch.charCodeAt(0) - 64, 0);
  const colLetters = number => { let s = ''; for (let n = number; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + (n - 1) % 26) + s; return s; };

  function sheetGrid(cells) {
    let maxRow = 0, maxCol = 0;
    for (const ref of cells.keys()) {
      const m = /^([A-Z]+)(\d+)$/.exec(ref);
      if (!m) continue;
      maxRow = Math.max(maxRow, Number(m[2]));
      maxCol = Math.max(maxCol, colNumber(m[1]));
    }
    return { maxRow, maxCol, get: (col, row) => cells.get(colLetters(col) + row) ?? '' };
  }

  // Excel çalışma kitabından (NetWorkbook.loadWorkbook çıktısı) saklanabilir veri kümesi çıkarır.
  function extract(workbook, sourceName) {
    const dataset = { version: 1, source: sourceName || '', loadedAt: new Date().toISOString(), sheets: {}, assignments: [], warnings: [] };
    for (const [rawName, sheet] of Object.entries(workbook.sheets)) {
      const name = upper(rawName);
      const mapping = SUBJECT_COLUMNS[name];
      if (!mapping) continue;
      const grid = sheetGrid(sheet.cells);
      const header = new Map();
      let assignCol = null;
      for (let c = 1; c <= grid.maxCol; c++) {
        const h = upper(grid.get(c, 3));
        if (h) header.set(h, c);
        if (upper(grid.get(c, 4)) === 'SINIFI') assignCol = c;
      }
      if (upper(grid.get(1, 3)) !== 'SINIF') { dataset.warnings.push(`${name}: 3. satırda SINIF başlığı yok, sayfa atlandı.`); continue; }
      if (!assignCol) { dataset.warnings.push(`${name}: “Derse giren öğretmen” tablosu bulunamadı, sayfa atlandı.`); continue; }
      const netColumns = [...header].filter(([h, c]) => c > 2 && c < assignCol && COLUMN_LABELS[h]);
      const session = {};
      for (const [h, c] of netColumns) {
        let s = null;
        for (let k = c; k >= 1 && !s; k--) s = upper(grid.get(k, 2)) || null;
        session[h] = name === 'LGS' ? 'LGS' : (s === 'AYT' ? 'AYT' : 'TYT');
      }
      const classes = {};
      let cls = null;
      for (let r = 5; r <= grid.maxRow; r++) {
        const label = clean(grid.get(1, r));
        if (label) { cls = label; classes[cls] = classes[cls] || {}; }
        if (!cls) continue;
        const trial = /^(\d+)/.exec(clean(grid.get(2, r)));
        if (trial) {
          const t = Number(trial[1]);
          for (const [h, c] of netColumns) {
            const raw = clean(grid.get(c, r));
            const v = raw === '' ? NaN : Number(raw.replace(',', '.'));
            if (Number.isFinite(v)) (classes[cls][h] = classes[cls][h] || {})[t] = Math.round(v * 100) / 100;
          }
        }
        const a = upper(grid.get(assignCol + 1, r)), b = upper(grid.get(assignCol + 2, r));
        if (!a && !b) continue;
        // Bazı sayfalarda ders ve öğretmen sütunlarının yeri değişmiş; ders adını tanıyarak ayır.
        const [subject, teacher] = mapping[a] ? [a, b] : mapping[b] ? [b, a] : [null, null];
        if (!subject) { dataset.warnings.push(`${name} · ${cls}: tanınmayan atama “${a}” / “${b}”.`); continue; }
        if (!teacher) { dataset.warnings.push(`${name} · ${cls}: ${subject} dersinin öğretmeni boş.`); continue; }
        dataset.assignments.push({ sheet: name, cls, subject, teacher: titleCase(teacher) });
      }
      dataset.sheets[name] = { session, columns: netColumns.map(([h]) => h), classes };
    }
    if (!dataset.assignments.length) {
      throw new Error('Dosyada öğretmen ataması bulunamadı. “Derse giren öğretmen” tablosu olan Sınıf Ders Netleri dosyasını seç.');
    }
    return dataset;
  }

  const num = v => v.toLocaleString('tr-TR', { maximumFractionDigits: 2 });
  const mean = list => list.length ? list.reduce((a, b) => a + b, 0) / list.length : null;

  // Saklanan veri kümesinden ekranın kullandığı modeli üretir (soru sayıları değişince yeniden çağrılır).
  function derive(dataset, questions) {
    const q = { ...DEFAULT_QUESTIONS, ...(questions || {}) };
    const trials = [...new Set(Object.values(dataset.sheets).flatMap(s =>
      Object.values(s.classes).flatMap(c => Object.values(c).flatMap(v => Object.keys(v).map(Number)))))].sort((a, b) => a - b);
    const issues = [];
    const panels = [];
    const covered = new Set();

    for (const a of dataset.assignments) {
      const sheet = dataset.sheets[a.sheet];
      for (const column of SUBJECT_COLUMNS[a.sheet][a.subject]) {
        if (!sheet.columns.includes(column)) continue;
        covered.add(`${a.sheet}|${a.cls}|${column}`);
        const session = sheet.session[column];
        const subject = COLUMN_LABELS[column];
        const count = q[`${session}|${subject}`] || null;
        const own = sheet.classes[a.cls]?.[column] || {};
        const points = [];
        for (const t of trials) {
          if (!(t in own)) continue;
          // Adil karşılaştırma: öğretmenin kendi şubesi ortalamaya katılmaz (n = karşılaştırılan diğer şube sayısı).
          const others = Object.entries(sheet.classes).filter(([cls]) => cls !== a.cls).map(([, c]) => c[column]?.[t]).filter(v => v !== undefined);
          const avg = mean(others);
          points.push({ t, net: own[t], avg, n: others.length, pct: count ? own[t] / count * 100 : null, avgPct: count ? avg / count * 100 : null });
        }
        const panel = {
          id: panels.length, teacher: a.teacher, sheet: a.sheet, cls: a.cls, column, session, subject,
          branch: BRANCH[subject] || subject, questions: count, points, issues: [],
        };
        panel.title = `${a.cls} · ${session} ${subject}`;
        const last = points[points.length - 1] || null;
        panel.last = last;
        panel.comparable = Boolean(last && last.n >= 1);
        panel.gapPct = panel.comparable && count ? last.pct - last.avgPct : null;
        panel.gapNet = panel.comparable ? last.net - last.avg : null;
        const first = points[0];
        panel.trendPct = panel.comparable && count && points.length > 1 ? (last.pct - last.avgPct) - (first.pct - first.avgPct) : null;

        // Şüpheli veri kontrolleri.
        const add = (level, text) => { const issue = { level, text, teacher: a.teacher, panel: panel.id, title: panel.title }; panel.issues.push(issue); issues.push(issue); };
        if (!points.length) add('info', 'Bu şube–ders için henüz net girilmemiş.');
        for (let i = 0; i < points.length; i++) {
          const d = points[i];
          if (count && d.net > count) add('error', `${d.t}. denemede net (${num(d.net)}) soru sayısından (${count}) büyük.`);
          if (count && d.net < -count / 4) add('error', `${d.t}. denemede net (${num(d.net)}) olası en düşük değerin altında.`);
          if (d.net === 0 && points.some(o => o !== d && Math.abs(o.net) >= 0.5)) add('warn', `${d.t}. denemede net tam 0,00 — veri girişi kontrol edilmeli.`);
          const prev = points[i - 1];
          if (prev && count && Math.abs(d.net - prev.net) > Math.max(count * 0.3, 3)) {
            add('warn', `${prev.t}. → ${d.t}. denemede ani değişim (${num(prev.net)} → ${num(d.net)}).`);
          }
        }
        const missing = trials.filter(t => t < (last?.t || 0) && !(t in own) && Object.values(sheet.classes).some(c => c[column]?.[t] !== undefined));
        if (missing.length) add('info', `${missing.join(', ')}. deneme neti boş (diğer şubelerde var).`);
        panels.push(panel);
      }
    }

    // Neti olup öğretmeni atanmamış dersler.
    const unassigned = [];
    for (const [name, sheet] of Object.entries(dataset.sheets)) {
      for (const [cls, cols] of Object.entries(sheet.classes)) {
        for (const column of Object.keys(cols)) {
          if (!covered.has(`${name}|${cls}|${column}`)) unassigned.push(`${cls} · ${sheet.session[column]} ${COLUMN_LABELS[column]}`);
        }
      }
    }

    // Öğretmen özetleri.
    const teachers = new Map();
    for (const p of panels) {
      if (!teachers.has(p.teacher)) teachers.set(p.teacher, { name: p.teacher, key: fold(p.teacher), panels: [] });
      teachers.get(p.teacher).panels.push(p);
    }
    for (const t of teachers.values()) {
      const cmp = t.panels.filter(p => p.gapPct !== null);
      t.classes = [...new Set(t.panels.map(p => p.cls))];
      t.subjects = [...new Set(t.panels.map(p => p.subject))];
      t.branches = [...new Set(t.panels.map(p => p.branch))];
      t.branch = mostCommon(t.panels.map(p => p.branch));
      t.comparable = cmp.length;
      t.above = cmp.filter(p => p.gapPct > 0).length;
      t.gapPct = mean(cmp.map(p => p.gapPct));
      t.trendPct = mean(cmp.filter(p => p.trendPct !== null).map(p => p.trendPct));
      t.issues = t.panels.flatMap(p => p.issues).filter(i => i.level !== 'info');
      // Genel başarı: her denemede, karşılaştırılabilen şube–derslerin ortalama başarı yüzdesi ve aynı ölçekteki okul ortalaması.
      t.overall = trials.map(trial => {
        const pts = t.panels.filter(p => p.questions).map(p => p.points.find(d => d.t === trial && d.n >= 1)).filter(Boolean);
        return pts.length ? { t: trial, pct: mean(pts.map(d => d.pct)), avgPct: mean(pts.map(d => d.avgPct)), n: pts.length } : null;
      }).filter(Boolean);
      t.lastPct = t.overall.length ? t.overall[t.overall.length - 1].pct : null;
      // Az veri: tek karşılaştırılabilir şube–ders ya da tek deneme. Sıralamaya katılmaz, ekranda işaretlenir.
      t.lowData = t.comparable < 2 || t.overall.length < 2;
      t.searchText = fold([t.name, ...t.subjects, ...t.branches, ...t.classes].join(' '));
    }
    // Branş içi sıralama (ortalamaya göre fark, yüksekten düşüğe).
    const branches = new Map();
    for (const t of teachers.values()) {
      if (!branches.has(t.branch)) branches.set(t.branch, []);
      branches.get(t.branch).push(t);
    }
    for (const list of branches.values()) {
      const ranked = list.filter(t => t.gapPct !== null && !t.lowData).sort((a, b) => b.gapPct - a.gapPct);
      list.forEach(t => { t.rank = ranked.indexOf(t) + 1 || null; t.rankOf = ranked.length; });
    }
    return {
      source: dataset.source, loadedAt: dataset.loadedAt, trials, panels,
      teachers: [...teachers.values()].sort((a, b) => a.name.localeCompare(b.name, 'tr')),
      branches: [...branches.keys()].sort((a, b) => a.localeCompare(b, 'tr')),
      issues, unassigned, warnings: dataset.warnings, questions: q,
    };
  }

  function mostCommon(list) {
    const counts = new Map();
    for (const x of list) counts.set(x, (counts.get(x) || 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] || '';
  }

  root.OgretmenPanosuEngine = { extract, derive, fold, DEFAULT_QUESTIONS, SHEET_NAMES, SHEET_ORDER, COLUMN_LABELS };
})(globalThis);
