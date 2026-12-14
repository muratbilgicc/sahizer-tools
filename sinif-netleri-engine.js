(function (root) {
  'use strict';

  const { AktarimHatasi, normalize, trialNumber, netString, loadWorkbook, createStyleBook, patchSheetXml, exportWorkbook } = root.NetWorkbook;

  const tyt = [
    ['TÜRKÇE', 'TÜRKÇE(T)'], ['TARİH', 'TARİH(T)'], ['COĞ', 'COĞRAFYA(T)'],
    ['FELSEFE', 'FELSEFE(T)'], ['MAT 1', 'T.MATEMATİK(T)'], ['GEO', 'GEOMETRİ(T)']
  ];
  const science = [['FİZİK', 'FİZİK(T)'], ['KİMYA', 'KİMYA(T)']];
  const aytMath = [['MAT 2', 'MATEMATİK(A)'], ['GEO 2', 'GEOMETRİ(A)']];
  const aytLiterature = [['EDEBİYAT', 'TÜRK DİLİ VE EDEBİYATI(A)'], ['TAR 1', 'TARİH-1(A)'], ['COĞ 1', 'COĞRAFYA-1(A)']];
  const groups = {
    TYT: { TYT: [...tyt, ...science, ['BİYO', 'BİYOLOJİ(T)']] },
    TM: {
      TYT: tyt,
      AYT: [...aytMath, ...aytLiterature]
    },
    MF: {
      TYT: [tyt[0], ['MATEMATİK', tyt[4][1]], ['GEOMETRİ', tyt[5][1]], ...science, ['BİYOLOJİ', 'BİYOLOJİ(T)']],
      AYT: [...aytMath, ['FİZİK 2', 'FİZİK(A)'], ['KİMYA 2', 'KİMYA(A)'], ['BİYO 2', 'BİYOLOJİ(A)']]
    },
    TS: {
      TYT: tyt.slice(0, 5),
      AYT: [...aytLiterature, ['TAR 2', 'TARİH-2(A)'], ['COĞ 2', 'COĞRAFYA-2(A)'], ['FEL GRU.', 'FELSEFE GRUBU(A)']]
    },
    LGS: { LGS: [
      ['TÜRKÇE', 'TÜRKÇE'], ['MAT', 'MATEMATİK'], ['FEN BİL.', 'FEN BİLİMLERİ'],
      ['İNK. TARİH', 'T.C. İNKILAP TARİHİ VE ATATÜRKÇÜLÜK'], ['İNG.', 'YABANCI DİL']
    ] }
  };

  function classKey(value, lgs) {
    const label = String(value).trim().replace(/^12\s*\/\s*12(?=\s|[A-Z])/i, '12');
    const key = normalize(label);
    if (lgs) return key.replace(/^8(?=[A-Z])/, '');
    return key.replace(/^M(?:ZN)?(?=(?:MF|TM|TYT|TS)[A-Z0-9]+$)/, 'MZN');
  }

  function headerColumns(sheet, row, firstColumn, lastColumn) {
    const columns = new Map();
    for (const [reference, value] of sheet.cells) {
      const [, column, number] = /^([A-Z]+)(\d+)$/.exec(reference) || [];
      const index = column && Array.from(column).reduce((total, char) => total * 26 + char.charCodeAt(0) - 64, 0);
      if (Number(number) !== row || index < firstColumn || index > lastColumn || !value) continue;
      const key = normalize(value);
      if (columns.has(key)) throw new AktarimHatasi(`Yinelenen ders başlığı: ${value}.`);
      columns.set(key, column);
    }
    return columns;
  }

  function examNumbers(titles, sessions) {
    const found = Object.fromEntries(sessions.map(session => [session, new Set()]));
    for (const value of titles) {
      const title = String(value || '').toUpperCase();
      for (const [, session, number] of title.matchAll(/(?:^|[^A-Z0-9])(LGS|TYT|AYT)[\s_-]*(\d+)(?![A-Z0-9])/g)) {
        if (found[session]) found[session].add(Number(number));
      }
    }
    return Object.fromEntries(sessions.map(session => {
      if (found[session].size > 1) throw new AktarimHatasi(`Rapor birden fazla ${session} denemesi içeriyor. Tek denemelik rapor seç.`);
      return [session, [...found[session]][0] || null];
    }));
  }

  async function readReport(bytes) {
    const workbook = await loadWorkbook(bytes);
    const sheet = Object.entries(workbook.sheets).find(([name]) => normalize(name) === 'GENELISTATISTIKLER')?.[1];
    const classColumn = ['A', 'B'].find(column => normalize(sheet?.cells.get(column + '2')) === 'SUBE');
    if (!classColumn) {
      throw new AktarimHatasi('Raporda Genel İstatistikler sayfası ve ŞUBE başlığı bulunamadı.');
    }
    const columns = headerColumns(sheet, 2, classColumn === 'A' ? 2 : 3, Infinity);
    const isLgs = columns.has('FENBILIMLERI') && columns.has('TURKCE');
    const sessions = isLgs ? ['LGS'] : ['TYT', 'AYT'].filter(session =>
      Object.values(groups).some(group => group[session]?.some(([, header]) => columns.has(normalize(header))))
    );
    if (!sessions.length) throw new AktarimHatasi('Raporda YKS veya LGS ders başlıkları bulunamadı.');

    const classes = new Map();
    for (const [reference, label] of sheet.cells) {
      const [, column, row] = /^([A-Z]+)(\d+)$/.exec(reference) || [];
      if (column !== classColumn || Number(row) < 3 || !label.trim()) continue;
      const key = classKey(label, isLgs);
      const valid = isLgs ? /^8\s*[A-ZÇĞİÖŞÜ]/i.test(label.trim()) : /^(?:12|MZN)(?:MF|TM|TYT|TS)[A-Z0-9]+$/.test(key);
      if (!valid) continue;
      if (classes.has(key)) throw new AktarimHatasi(`Raporda aynı şube birden fazla kez yer alıyor: ${label}.`);
      classes.set(key, { label, row });
    }
    if (!classes.size) throw new AktarimHatasi('Raporda aktarılabilir şube bulunamadı.');
    const examColumn = columns.get('SINAV');
    const examTitles = examColumn
      ? [...classes.values()].map(({ row }) => sheet.cells.get(examColumn + row))
      : Object.values(workbook.sheets).map(page => page.cells.get('D5'));
    return { sheet, columns, classes, sessions, numbers: examNumbers(examTitles, sessions) };
  }

  function findTargetRows(sheet, isLgs) {
    const rows = new Map();
    const classLabels = new Map();
    const positions = [...sheet.cells.keys()].filter(ref => /^[AB]\d+$/.test(ref))
      .map(ref => Number(ref.slice(1))).filter(row => row > 3);
    let current = null;
    for (const row of [...new Set(positions)].sort((a, b) => a - b)) {
      const label = sheet.cells.get('A' + row);
      if (label?.trim()) {
        current = classKey(label, isLgs);
        if (classLabels.has(current)) throw new AktarimHatasi(`Ana dosyada şube tekrarlanıyor: ${label.trim()}.`);
        classLabels.set(current, label.trim());
      }
      const trial = trialNumber(sheet.cells.get('B' + row));
      if (!current || trial === null) continue;
      const key = current + '|' + trial;
      if (rows.has(key)) throw new AktarimHatasi(`Ana dosyada deneme satırı tekrarlanıyor: ${classLabels.get(current)}, ${trial}. deneme.`);
      rows.set(key, row);
    }
    return { rows, classLabels };
  }

  async function prepare(targetBytes, reports, trials) {
    const sources = new Map();
    const matched = new Map();
    for (const report of Array.isArray(reports) ? reports : [reports]) {
      matched.set(report, new Set());
      for (const session of report.sessions) {
        if (sources.has(session)) throw new AktarimHatasi(`${session} için birden fazla rapor seçildi.`);
        if (!Number.isInteger(trials[session]) || trials[session] < 1) {
          throw new AktarimHatasi(`${session} için hedef deneme numarasını gir.`);
        }
        sources.set(session, report);
      }
    }
    if (!sources.size) throw new AktarimHatasi('Aktarım için en az bir rapor seç.');

    const target = await loadWorkbook(targetBytes);
    const styleBook = createStyleBook(target.stylesXml);
    const tables = new Map();
    const changes = [];
    const sections = [];
    const missingRows = [];
    const missingClasses = [];
    const missingSheets = [];
    const patches = new Map();
    let preserved = 0;
    let empty = 0;
    let rounded = 0;

    for (const [name, sessions] of Object.entries(groups)) {
      const active = Object.keys(sessions).filter(session => sources.has(session));
      const sheet = target.sheets[name];
      if (!active.length) {
        // Untouched tables are still tidied so the whole workbook looks the same.
        if (sheet && normalize(sheet.cells.get('A3')) === 'SINIF') {
          try {
            const { rows } = findTargetRows(sheet, name === 'LGS');
            const subjectCount = Object.values(sessions).reduce((count, subjects) => count + subjects.length, 0);
            tables.set(name, { sheet, sessions, rows, columns: headerColumns(sheet, 3, 3, 2 + subjectCount), updates: new Map() });
          } catch { /* Unrecognised layout: leave the sheet exactly as it is. */ }
        }
        continue;
      }
      const isSözel = name === 'TS';
      if (!sheet && isSözel) {
        if (active.some(session => [...sources.get(session).classes.keys()].some(key => /^(12|MZN)TS/.test(key)))) {
          missingSheets.push(name);
        }
        continue;
      }
      if (!sheet || normalize(sheet.cells.get('A3')) !== 'SINIF') {
        throw new AktarimHatasi(`Ana dosyada ${name} sınıf tablosu bulunamadı.`);
      }

      const { rows, classLabels } = findTargetRows(sheet, name === 'LGS');
      const subjectCount = Object.values(sessions).reduce((count, subjects) => count + subjects.length, 0);
      const columns = headerColumns(sheet, 3, 3, 2 + subjectCount);
      const updates = new Map();
      tables.set(name, { sheet, sessions, rows, columns, updates });

      for (const session of active) {
        const report = sources.get(session);
        // Older reports can omit Sözel-only subjects when they have no matching Sözel classes.
        if (isSözel && ![...classLabels.keys()].some(key => report.classes.has(key))) continue;
        const trial = trials[session];
        const subjects = sessions[session].map(([label, heading]) => {
          const sourceColumn = report.columns.get(normalize(heading));
          const targetColumn = columns.get(normalize(label));
          if (!sourceColumn || !targetColumn) throw new AktarimHatasi(`${name} / ${session} ders başlığı eksik: ${!sourceColumn ? heading : label}.`);
          return { label, sourceColumn, targetColumn };
        });
        const sectionChanges = [];

        for (const [key, label] of classLabels) {
          const source = report.classes.get(key);
          if (!source) {
            if (!missingClasses.includes(label)) missingClasses.push(label);
            continue;
          }
          matched.get(report).add(key);
          const row = rows.get(key + '|' + trial);
          if (!row) {
            missingRows.push(`${label} · ${session} · ${trial}. Deneme`);
            continue;
          }

          for (const { label: subject, sourceColumn, targetColumn } of subjects) {
            const cell = targetColumn + row;
            if (sheet.occupied.has(cell)) {
              preserved++;
              continue;
            }
            const value = netString(report.sheet.cells.get(sourceColumn + source.row));
            if (value === null) {
              empty++;
              continue;
            }
            updates.set(cell, value);
            const change = { sheet: name, label, session, trial, subject, cell, value };
            changes.push(change);
            sectionChanges.push(change);
          }
        }
        if (sectionChanges.length) {
          sections.push({ sheet: name, session, trial, subjects: subjects.map(({ label }) => label), changes: sectionChanges });
        }
      }
    }

    // Every net cell (new or already filled) gets two decimals, a "0.00" format and one bold font.
    const grids = [...tables].map(([name, table]) => {
      const cells = [];
      const subjectColumns = Object.values(table.sessions).flat()
        .map(([label]) => table.columns.get(normalize(label))).filter(Boolean);
      for (const row of table.rows.values()) for (const column of subjectColumns) cells.push(column + row);
      return { ...table, name, cells };
    });
    let netFont = null;
    if (styleBook) {
      const counts = new Map();
      for (const { sheet, cells } of grids) for (const cell of cells) {
        const style = sheet.styleOf.get(cell) || 0;
        if (sheet.occupied.has(cell) && styleBook.numFmtOf(style) === 2) {
          const font = styleBook.fontOf(style);
          counts.set(font, (counts.get(font) || 0) + 1);
        }
      }
      const common = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
      const first = grids.find(grid => grid.cells.length);
      const fallback = first ? styleBook.fontOf(first.sheet.styleOf.get(first.cells[0]) || 0) : 0;
      netFont = styleBook.boldFont(common ?? fallback);
    }
    for (const { name, sheet, cells, updates } of grids) {
      const styles = new Map();
      for (const cell of cells) {
        if (!updates.has(cell) && sheet.occupied.has(cell) && !sheet.formulas.has(cell)) {
          const current = sheet.cells.get(cell);
          const value = netString(current);
          if (value !== null && value !== current) {
            updates.set(cell, value);
            rounded++;
          }
        }
        if (styleBook && (sheet.styleOf.has(cell) || updates.has(cell))) {
          const style = styleBook.netStyle(sheet.styleOf.get(cell) || 0, netFont);
          if (style !== (sheet.styleOf.get(cell) || 0) || !sheet.styleOf.has(cell)) styles.set(cell, style);
        }
      }
      if (updates.size || styles.size) patches.set(sheet.path, patchSheetXml(sheet.xml, updates, name, styles));
    }
    const stylesXml = styleBook?.serialize();
    if (stylesXml) patches.set(target.stylesPath, stylesXml);

    const unmatched = [...matched].flatMap(([report, keys]) =>
      [...report.classes].filter(([key]) => !keys.has(key)).map(([, entry]) => entry.label));
    return { changes, sections, preserved, empty, rounded, unmatched, missingRows, missingClasses, missingSheets, generate: () => exportWorkbook(target, patches) };
  }

  root.SinifNetleriEngine = { readReport, prepare };
})(globalThis);
