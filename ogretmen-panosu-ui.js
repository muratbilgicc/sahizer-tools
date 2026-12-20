(function () {
  'use strict';

  const engine = window.OgretmenPanosuEngine;
  const $ = id => document.getElementById(id);
  const STORE_DATA = 'sahizer.ogretmenPanosu.data';
  const STORE_Q = 'sahizer.ogretmenPanosu.questions';
  const STORE_LAST = 'sahizer.ogretmenPanosu.sonOgretmen';
  const depo = window.SahizerDepo;
  const SVG = 'http://www.w3.org/2000/svg';
  const pctFmt = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const netFmt = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const dateFmt = new Intl.DateTimeFormat('tr-TR', { dateStyle: 'long', timeStyle: 'short' });
  const pct = v => (v < -0.05 ? '−%' : '%') + pctFmt.format(Math.abs(v));
  const pts = v => (v > 0.05 ? '+' : v < -0.05 ? '−' : '±') + pctFmt.format(Math.abs(v)) + ' puan';
  const signedNet = v => (v > 0 ? '+' : v < 0 ? '−' : '±') + netFmt.format(Math.abs(v));

  const state = { dataset: null, model: null, teacher: null, view: 'teacher', search: '', branch: '', sortKey: 'name', sortDir: 1, listSort: 'name', questions: null };

  // ---------- DOM helpers ----------
  function el(tag, attrs = {}, ...children) {
    const svg = tag.startsWith('svg:');
    const node = svg ? document.createElementNS(SVG, tag.slice(4)) : document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v === null || v === undefined || v === false) continue;
      if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
      else if (k === 'class') node.setAttribute('class', v);
      else node.setAttribute(k, v === true ? '' : v);
    }
    for (const c of children.flat(Infinity)) {
      if (c === null || c === undefined || c === false) continue;
      node.append(c.nodeType ? c : document.createTextNode(String(c)));
    }
    return node;
  }

  // ---------- Storage ----------
  function readJson(key) { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } }
  function writeJson(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
  }

  // ---------- Tooltip ----------
  const tip = $('tip');
  function showTip(x, y, title, rows) {
    tip.replaceChildren(el('strong', {}, title), ...rows.map(([k, v]) => el('div', { class: 'row' }, el('span', {}, k), el('span', {}, v))));
    tip.hidden = false;
    const r = tip.getBoundingClientRect();
    let left = x + 14, top = y + 14;
    if (left + r.width > innerWidth - 8) left = x - r.width - 14;
    if (top + r.height > innerHeight - 8) top = y - r.height - 14;
    tip.style.left = Math.max(8, left) + 'px';
    tip.style.top = Math.max(8, top) + 'px';
  }
  const hideTip = () => { tip.hidden = true; };

  // ---------- Charts ----------
  function niceStep(span) {
    if (span <= 0) return 1;
    const base = Math.pow(10, Math.floor(Math.log10(span)));
    for (const m of [1, 2, 2.5, 5, 10]) if (m * base >= span) return m * base;
    return 10 * base;
  }
  function scaleFor(values, tickCount = 4) {
    const low = Math.min(0, ...values), high = Math.max(...values, 1);
    const step = niceStep((high - low) / tickCount);
    const min = Math.floor(low / step) * step, max = Math.ceil((high * 1.04) / step) * step;
    const ticks = [];
    for (let v = min; v <= max + step / 2; v += step) ticks.push(Math.round(v * 1e6) / 1e6);
    return { min, max, ticks };
  }

  // series: [{ key, label, color, dashed }]; rows: [{ t, [key]: value, ... }]; tipRows(row) -> [[label, value]]
  function lineChart({ trials, rows, series, width = 340, height = 170, label, tipTitle, tipRows, valueLabel }) {
    const L = 40, R = 50, T = 12, B = 24;
    const values = rows.flatMap(r => series.map(s => r[s.key]).filter(v => v !== null && v !== undefined));
    const { min, max, ticks } = scaleFor(values.length ? values : [0]);
    const x = t => L + (trials.length === 1 ? (width - L - R) / 2 : (trials.indexOf(t) / (trials.length - 1)) * (width - L - R));
    const y = v => T + (1 - (v - min) / (max - min || 1)) * (height - T - B);
    const svg = el('svg:svg', { class: 'chart', viewBox: `0 0 ${width} ${height}`, role: 'img', 'aria-label': label });
    for (const v of ticks) {
      svg.append(el('svg:line', { x1: L, x2: width - R, y1: y(v), y2: y(v), stroke: v === 0 ? 'var(--axis)' : 'var(--grid)', 'stroke-width': 1 }));
      svg.append(el('svg:text', { x: L - 6, y: y(v) + 4, 'text-anchor': 'end' }, (v < 0 ? '−%' : '%') + String(Math.abs(v)).replace('.', ',')));
    }
    for (const t of trials) svg.append(el('svg:text', { x: x(t), y: height - 6, 'text-anchor': 'middle' }, `${t}. D`));
    const cross = el('svg:line', { y1: T, y2: height - B, stroke: 'var(--axis)', 'stroke-width': 1, visibility: 'hidden' });
    svg.append(cross);
    for (const s of series) {
      const pts = rows.filter(r => r[s.key] !== null && r[s.key] !== undefined);
      if (!pts.length) continue;
      svg.append(el('svg:path', {
        d: pts.map((r, i) => `${i ? 'L' : 'M'}${x(r.t)},${y(r[s.key])}`).join(''),
        fill: 'none', stroke: s.color, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-dasharray': s.dashed ? '4 3' : null,
      }));
      if (!s.dashed) for (const r of pts) svg.append(el('svg:circle', { cx: x(r.t), cy: y(r[s.key]), r: 4, fill: s.color, stroke: 'var(--surface)', 'stroke-width': 2 }));
    }
    const main = series[0], lastRow = [...rows].reverse().find(r => r[main.key] !== null && r[main.key] !== undefined);
    if (lastRow) svg.append(el('svg:text', { class: 'val', x: x(lastRow.t) + 8, y: y(lastRow[main.key]) + 4 }, valueLabel ? valueLabel(lastRow) : pct(lastRow[main.key])));
    if (rows.length) {
      const hit = el('svg:rect', { x: L - 12, y: 0, width: width - L - R + 24, height, fill: 'transparent' });
      const pick = clientX => {
        const box = svg.getBoundingClientRect();
        const px = (clientX - box.left) * width / box.width;
        return rows.reduce((best, r) => Math.abs(x(r.t) - px) < Math.abs(x(best.t) - px) ? r : best, rows[0]);
      };
      hit.addEventListener('pointermove', evt => {
        const r = pick(evt.clientX);
        cross.setAttribute('x1', x(r.t)); cross.setAttribute('x2', x(r.t)); cross.setAttribute('visibility', 'visible');
        showTip(evt.clientX, evt.clientY, tipTitle(r), tipRows(r));
      });
      hit.addEventListener('pointerleave', () => { cross.setAttribute('visibility', 'hidden'); hideTip(); });
      svg.append(hit);
    }
    return svg;
  }

  function gapBars(panels) {
    const rows = panels.filter(p => p.gapPct !== null).sort((a, b) => b.gapPct - a.gapPct);
    if (!rows.length) return el('p', { class: 'op-empty-msg' }, 'Diğer şubelerle karşılaştırılabilen şube–ders yok.');
    const W = 760, rowH = 26, L = 220, R = 84, T = 4, H = T + rows.length * rowH + 22;
    const ext = niceStep(Math.max(...rows.map(p => Math.abs(p.gapPct))) * 1.1);
    const mid = L + (W - L - R) / 2;
    const x = v => mid + (v / ext) * ((W - L - R) / 2);
    const svg = el('svg:svg', { class: 'chart', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Son denemede diğer şubelerin ortalamasına göre fark, şube–ders bazında' });
    for (const v of [-ext, -ext / 2, 0, ext / 2, ext]) {
      svg.append(el('svg:line', { x1: x(v), x2: x(v), y1: T, y2: H - 20, stroke: v === 0 ? 'var(--axis)' : 'var(--grid)' }));
      svg.append(el('svg:text', { x: x(v), y: H - 6, 'text-anchor': 'middle' }, v === 0 ? '0' : (v > 0 ? '+' : '−') + String(Math.abs(v)).replace('.', ',')));
    }
    rows.forEach((p, i) => {
      const top = T + i * rowH, x0 = Math.min(x(0), x(p.gapPct)), w = Math.max(Math.abs(x(p.gapPct) - x(0)), 1.5);
      const g = el('svg:g', { tabindex: 0, 'aria-label': `${p.title}: ${pts(p.gapPct)}` });
      g.append(el('svg:rect', { x: 0, y: top, width: W, height: rowH, fill: 'transparent' }));
      g.append(el('svg:text', { class: 'lbl', x: L - 10, y: top + rowH / 2 + 4, 'text-anchor': 'end' }, p.title));
      g.append(el('svg:rect', { class: 'bar', x: x0, y: top + 4, width: w, height: rowH - 8, rx: 4, fill: p.gapPct >= 0 ? 'var(--s1)' : 'var(--neg)' }));
      g.append(el('svg:text', { class: 'val', x: p.gapPct >= 0 ? x(p.gapPct) + 6 : x(p.gapPct) - 6, y: top + rowH / 2 + 4, 'text-anchor': p.gapPct >= 0 ? 'start' : 'end' }, pts(p.gapPct).replace(' puan', '')));
      const rowsFor = () => [['Deneme', `${p.last.t}. deneme`], ['Şube', `${netFmt.format(p.last.net)} net · ${pct(p.last.pct)}`], ['Diğer şubelerin ortalaması', `${netFmt.format(p.last.avg)} net · ${pct(p.last.avgPct)}`], ['Fark', pts(p.gapPct)]];
      g.addEventListener('pointermove', evt => showTip(evt.clientX, evt.clientY, p.title, rowsFor()));
      g.addEventListener('pointerleave', hideTip);
      g.addEventListener('focus', () => { const b = g.getBoundingClientRect(); showTip(b.left + L, b.bottom, p.title, rowsFor()); });
      g.addEventListener('blur', hideTip);
      svg.append(g);
    });
    return svg;
  }

  const legend = (a, b) => el('div', { class: 'op-legend' },
    el('span', {}, el('svg:svg', { viewBox: '0 0 26 10', 'aria-hidden': 'true' },
      el('svg:line', { x1: 1, y1: 5, x2: 25, y2: 5, stroke: 'var(--s1)', 'stroke-width': 2 }),
      el('svg:circle', { cx: 13, cy: 5, r: 4, fill: 'var(--s1)', stroke: 'var(--surface)', 'stroke-width': 2 })), a),
    el('span', {}, el('svg:svg', { viewBox: '0 0 26 10', 'aria-hidden': 'true' },
      el('svg:line', { x1: 1, y1: 5, x2: 25, y2: 5, stroke: 'var(--ref)', 'stroke-width': 2, 'stroke-dasharray': '4 3' })), b));

  // ---------- Teacher report ----------
  function deltaBadge(p) {
    if (!p.last) return el('span', { class: 'delta flat' }, 'Veri yok');
    if (p.gapPct === null) return el('span', { class: 'delta flat', title: 'Bu ders ve alanda karşılaştırılacak başka şube yok' }, 'Karşılaştırma yok');
    const dir = p.gapPct > 0.05 ? 'up' : p.gapPct < -0.05 ? 'down' : 'flat';
    return el('span', { class: 'delta ' + dir, title: `${p.last.t}. denemede diğer şubelerin ortalamasına göre` },
      (dir === 'up' ? '▲ ' : dir === 'down' ? '▼ ' : '● ') + pts(p.gapPct) + (dir === 'up' ? ' üstünde' : dir === 'down' ? ' altında' : ''));
  }

  function panelCard(p, trials) {
    const rows = p.points.map(d => ({ ...d, own: d.pct, ref: d.n > 1 ? d.avgPct : null }));
    return el('article', { class: 'op-panel' },
      el('h4', {}, p.title),
      el('div', { class: 'meta' }, el('span', {}, p.questions ? `${p.questions} soru` : 'Soru sayısı yok'), deltaBadge(p)),
      p.points.length && p.questions ? lineChart({
        trials, rows, label: `${p.title}: deneme bazlı başarı yüzdesi`,
        series: [{ key: 'own', color: 'var(--s1)' }, { key: 'ref', color: 'var(--ref)', dashed: true }],
        valueLabel: r => pct(r.own),
        tipTitle: r => `${r.t}. deneme · ${p.cls}`,
        tipRows: r => [['Şube', `${netFmt.format(r.net)} net · ${pct(r.pct)}`],
          ...(r.n >= 1 ? [['Diğer şubelerin ortalaması', `${netFmt.format(r.avg)} net · ${pct(r.avgPct)}`], ['Fark', pts(r.pct - r.avgPct)], ['Karşılaştırılan', `${r.n} şube`]] : [['Diğer şubelerin ortalaması', 'Tek şube, karşılaştırma yok']])],
      }) : el('p', { class: 'op-empty-msg' }, p.points.length ? 'Bu ders için soru sayısı tanımlı değil.' : 'Bu şube–ders için henüz net girilmemiş.'),
      p.issues.filter(i => i.level !== 'info').map(i => el('div', { class: 'flag' }, '⚠ ' + i.text)),
      p.points.length ? el('table', { class: 'op-table mini' },
        el('colgroup', {}, ['c-t', 'c-net', 'c-pct', 'c-avg', 'c-gap'].map(c => el('col', { class: c }))),
        el('thead', {}, el('tr', {},
          el('th', {}, 'Deneme'), el('th', { class: 'num' }, 'Net'), el('th', { class: 'num' }, 'Başarı'),
          el('th', { class: 'num', title: 'Aynı alandaki diğer şubelerin ortalaması' }, 'Diğer ort.'), el('th', { class: 'num', title: 'Diğer şubelerin ortalamasına göre fark (yüzde puanı)' }, 'Fark'))),
        el('tbody', {}, p.points.map(d => {
          const gap = d.n > 1 && d.pct !== null && d.avgPct !== null ? d.pct - d.avgPct : null;
          return el('tr', {},
            el('td', {}, `${d.t}. D`), el('td', { class: 'num' }, netFmt.format(d.net)),
            el('td', { class: 'num' }, d.pct === null ? '—' : pct(d.pct)),
            el('td', { class: 'num' }, d.n > 1 && d.avgPct !== null ? pct(d.avgPct) : '—'),
            el('td', { class: 'num gap' + (gap === null ? '' : gap > 0.05 ? ' up' : gap < -0.05 ? ' down' : '') },
              gap === null ? '—' : (gap > 0.05 ? '+' : gap < -0.05 ? '−' : '±') + pctFmt.format(Math.abs(gap))));
        }))) : null);
  }

  function tile(label, value, note) {
    return el('div', { class: 'op-tile' }, el('div', { class: 'label' }, label), el('div', { class: 'value' }, value), el('div', { class: 'note' }, note));
  }

  function summarySentence(t) {
    const o = t.overall;
    if (!o.length) return [`${t.name} için diğer şubelerle karşılaştırılabilen deneme verisi henüz yok.`];
    const last = o[o.length - 1], gap = last.pct - last.avgPct;
    const parts = [
      `${t.name}, ${t.classes.length} şubede ${t.subjects.join(', ')} derslerine giriyor. `,
      `${last.t}. denemede şubelerinin ortalama başarısı `, el('strong', {}, pct(last.pct)),
      `; aynı ders ve alanlardaki diğer şubelerin ortalaması `, el('strong', {}, pct(last.avgPct)), ` (`,
      el('strong', {}, pts(gap)), gap >= 0 ? ' üstünde). ' : ' altında). ',
    ];
    if (t.trendPct !== null && o.length > 1) {
      parts.push(Math.abs(t.trendPct) < 0.5
        ? 'Denemeler boyunca diğer şubelerin ortalamasına göre konumu yaklaşık aynı kaldı.'
        : t.trendPct > 0 ? ['İlk denemeye göre diğer şubelerle arasındaki fark ', el('strong', {}, pts(t.trendPct)), ' lehine gelişti.']
          : ['İlk denemeye göre diğer şubelerin ortalamasına göre konumu ', el('strong', {}, pts(t.trendPct)), ' geriledi.']);
    }
    return parts;
  }

  function teacherReport(t, { print = false } = {}) {
    const m = state.model;
    const lastO = t.overall[t.overall.length - 1];
    const node = el('div', { class: 'op-report' },
      el('div', { class: 'op-teacher-head' },
        el('div', {}, el('h2', {}, t.name), el('p', {}, `${t.branches.join(', ')} · ${t.classes.join(', ')}`)),
        print ? el('p', {}, `Kaynak: ${m.source} · ${dateFmt.format(new Date(m.loadedAt))}`) :
          el('div', { class: 'op-toolbar op-no-print' },
            el('button', { type: 'button', class: 'btn-ghost', onclick: () => window.print() }, 'Raporu yazdır / PDF'))),
      el('div', { class: 'op-tiles' },
        tile('Son deneme başarısı', lastO ? pct(lastO.pct) : '—', lastO ? `${lastO.t}. deneme · diğer şubelerin ortalaması ${pct(lastO.avgPct)}` : 'Karşılaştırılabilir veri yok'),
        tile('Diğer şubelerin ortalamasının üstünde', t.comparable ? el('span', {}, `${t.above}`, el('small', {}, ` / ${t.comparable}`)) : '—', 'Son denemede, şube–ders sayısı'),
        tile('Branş içi sıra', t.rank && t.rankOf > 1 ? el('span', {}, `${t.rank}.`, el('small', {}, ` / ${t.rankOf}`)) : '—',
          t.rankOf > 1 ? `${t.branch} öğretmenleri arasında, ortalamaya göre farka göre` : 'Bu branşta karşılaştırılacak başka öğretmen yok'),
        tile('Gelişim', t.trendPct === null ? '—' : pts(t.trendPct), 'İlk denemeden son denemeye, diğer şubelerin ortalamasına göre farkın değişimi')),
      el('section', { class: 'op-card' },
        el('h3', {}, 'Genel başarı gidişatı'),
        el('p', { class: 'lede' }, 'Her denemede öğretmenin girdiği tüm şube–derslerin ortalama başarı yüzdesi ve aynı ders–alanların diğer şubelerin ortalaması.'),
        el('p', { class: 'op-summary' }, summarySentence(t)),
        t.overall.length ? [legend(`${t.name} · şubelerinin ortalaması`, 'Aynı ders ve alanların diğer şubelerin ortalaması'),
          lineChart({
            trials: m.trials, rows: t.overall.map(d => ({ ...d, own: d.pct, ref: d.avgPct })), width: 760, height: 230,
            label: `${t.name}: deneme bazlı genel başarı`,
            series: [{ key: 'own', color: 'var(--s1)' }, { key: 'ref', color: 'var(--ref)', dashed: true }],
            tipTitle: r => `${r.t}. deneme`,
            tipRows: r => [['Şubelerinin ortalaması', pct(r.own)], ['Diğer şubelerin ortalaması', pct(r.ref)], ['Fark', pts(r.own - r.ref)], ['Hesaba katılan', `${r.n} şube–ders`]],
          })] : null),
      el('section', { class: 'op-card' },
        el('h3', {}, 'Son denemede diğer şubelerin ortalamasına göre fark'),
        el('p', { class: 'lede' }, 'Her çubuk bir şube–ders. Sağdakiler diğer şubelerin ortalamasının üstünde, soldakiler altında (yüzde puanı).'),
        gapBars(t.panels)));
    if (t.issues.length) {
      node.append(el('section', { class: 'op-card' }, el('h3', {}, `Kontrol edilmesi gereken veriler (${t.issues.length})`),
        el('ul', { class: 'op-issues' }, t.issues.map(i => el('li', {}, el('span', { class: 'lvl ' + i.level }, i.level === 'error' ? 'Hata' : 'Uyarı'), el('span', {}, `${i.title}: ${i.text}`))))));
    }
    node.append(legend('Şubenin başarı yüzdesi', 'Diğer şubelerin ortalaması (aynı alan)'));
    for (const sheet of engine.SHEET_ORDER) {
      const list = t.panels.filter(p => p.sheet === sheet);
      if (!list.length) continue;
      node.append(el('div', { class: 'op-sheet-title' }, el('h3', {}, engine.SHEET_NAMES[sheet]), el('span', {}, `${list.length} grafik`)),
        el('div', { class: 'op-grid' }, list.map(p => panelCard(p, m.trials))));
    }
    return node;
  }

  // ---------- All teachers ----------
  const COLS = [
    ['name', 'Öğretmen'], ['branch', 'Branş'], ['classes', 'Şube', true], ['lastPct', 'Başarı', true],
    ['refPct', 'Diğer ort.', true], ['gapPct', 'Fark', true], ['trendPct', 'Gelişim', true], ['rank', 'Sıra', true], ['issues', 'Uyarı', true],
  ];
  function teacherValue(t, key) {
    const last = t.overall[t.overall.length - 1];
    switch (key) {
      case 'name': return t.name;
      case 'branch': return t.branch;
      case 'classes': return t.classes.length;
      case 'lastPct': return t.lastPct;
      case 'refPct': return last ? last.avgPct : null;
      case 'rank': return t.rank && t.rankOf > 1 ? t.rank : null;
      case 'issues': return t.issues.length;
      default: return t[key];
    }
  }
  function allTeachersView() {
    const list = filteredTeachers().map(x => x.t);
    list.sort((a, b) => {
      const va = teacherValue(a, state.sortKey), vb = teacherValue(b, state.sortKey);
      if (va === null && vb === null) return 0;
      if (va === null) return 1;
      if (vb === null) return -1;
      return (typeof va === 'string' ? va.localeCompare(vb, 'tr') : va - vb) * state.sortDir;
    });
    const head = el('tr', {}, COLS.map(([key, label, num]) => el('th', {
      'data-key': key, class: num ? 'num' : null, scope: 'col',
      'aria-sort': state.sortKey === key ? (state.sortDir > 0 ? 'ascending' : 'descending') : null,
      onclick: () => { state.sortDir = state.sortKey === key ? -state.sortDir : (num && key !== 'rank' ? -1 : 1); state.sortKey = key; render(); },
    }, label + (state.sortKey === key ? (state.sortDir > 0 ? ' ↑' : ' ↓') : ''))));
    const body = list.map(t => {
      const last = t.overall[t.overall.length - 1];
      return el('tr', { class: 'click', tabindex: 0, onclick: () => openTeacher(t.name), onkeydown: e => { if (e.key === 'Enter') openTeacher(t.name); } },
        el('td', {}, el('strong', {}, t.name)), el('td', {}, t.branch), el('td', { class: 'num' }, t.classes.length),
        el('td', { class: 'num' }, t.lastPct === null ? '—' : pct(t.lastPct)),
        el('td', { class: 'num' }, last ? pct(last.avgPct) : '—'),
        el('td', { class: 'num' }, t.gapPct === null ? '—' : el('span', { class: 'delta ' + (t.gapPct > 0.05 ? 'up' : t.gapPct < -0.05 ? 'down' : 'flat') }, pts(t.gapPct).replace(' puan', ''))),
        el('td', { class: 'num' }, t.trendPct === null ? '—' : pts(t.trendPct).replace(' puan', '')),
        el('td', { class: 'num' }, t.rank && t.rankOf > 1 ? `${t.rank} / ${t.rankOf}` : '—'),
        el('td', { class: 'num' }, t.issues.length ? el('span', { class: 'op-pill' }, t.issues.length) : ''));
    });
    return el('section', { class: 'op-card' },
      el('div', { class: 'op-teacher-head' },
        el('div', {}, el('h2', {}, 'Tüm öğretmenler'),
          el('p', {}, state.branch ? `${state.branch} branşı · ${list.length} öğretmen` : `${list.length} öğretmen · branş seçerek yalnızca aynı branştakileri karşılaştırabilirsin`)),
        el('div', { class: 'op-toolbar op-no-print' }, el('button', { type: 'button', class: 'btn-ghost', onclick: printAll }, `Bu ${list.length} öğretmenin raporunu yazdır`))),
      el('p', { class: 'lede' }, 'Başarı: son denemede şubelerin ortalama başarı yüzdesi. Fark ve gelişim: diğer şubelerin ortalamasına göre yüzde puanı. Sıra: branş içindeki sıra. Sütun başlığına tıklayarak sırala, satıra tıklayınca öğretmenin raporu açılır.'),
      el('div', { class: 'op-scroll' }, el('table', { class: 'op-table' }, el('thead', {}, head), el('tbody', {}, body))));
  }

  // ---------- Data check ----------
  function issuesView() {
    const m = state.model;
    const serious = m.issues.filter(i => i.level !== 'info');
    const info = m.issues.filter(i => i.level === 'info');
    return el('div', {},
      el('section', { class: 'op-card' }, el('h2', {}, 'Veri kontrolü'),
        el('p', { class: 'lede' }, 'Excel’deki olası giriş hatalarını ve eksikleri gösterir. Düzelttikten sonra güncel Excel’i yeniden yükle.'),
        serious.length ? el('ul', { class: 'op-issues' }, serious.map(i => el('li', {},
          el('span', { class: 'lvl ' + i.level }, i.level === 'error' ? 'Hata' : 'Uyarı'),
          el('span', {}, el('button', { type: 'button', onclick: () => openTeacher(i.teacher) }, i.teacher), ` · ${i.title}: ${i.text}`))))
          : el('p', { class: 'op-empty-msg' }, 'Şüpheli net değeri bulunmadı.')),
      info.length ? el('section', { class: 'op-card' }, el('h3', {}, `Eksik netler (${info.length})`),
        el('ul', { class: 'op-issues' }, info.map(i => el('li', {}, el('span', {}, el('button', { type: 'button', onclick: () => openTeacher(i.teacher) }, i.teacher), ` · ${i.title}: ${i.text}`))))) : null,
      m.unassigned.length ? el('section', { class: 'op-card' }, el('h3', {}, `Öğretmeni atanmamış dersler (${m.unassigned.length})`),
        el('p', { class: 'lede' }, 'Bu şube–derslerin neti var ama “Derse giren öğretmen” tablosunda öğretmeni yok; bu yüzden hiçbir öğretmenin raporunda görünmezler.'),
        el('p', { class: 'op-summary' }, m.unassigned.join(' · '))) : null,
      m.warnings.length ? el('section', { class: 'op-card' }, el('h3', {}, 'Okuma uyarıları'),
        el('ul', { class: 'op-issues' }, m.warnings.map(w => el('li', {}, w)))) : null);
  }

  // ---------- Sidebar ----------
  function filteredTeachers() {
    const q = engine.fold(state.search);
    return state.model.teachers
      .filter(t => !state.branch || t.branches.includes(state.branch))
      .map(t => {
        if (!q) return { t, why: null };
        if (!t.searchText.includes(q)) return null;
        if (engine.fold(t.name).includes(q)) return { t, why: null };
        const hits = t.panels.filter(p => engine.fold(`${p.cls} ${p.subject} ${p.session} ${p.branch}`).includes(q) || engine.fold(p.cls).includes(q) || engine.fold(p.subject).includes(q));
        return { t, why: [...new Set(hits.map(p => p.title))].slice(0, 3).join(' · ') || t.branches.join(', ') };
      })
      .filter(Boolean)
      .sort((a, b) => {
        if (state.listSort === 'name') return 0; // model zaten ada göre sıralı
        const dir = state.listSort === 'gap-asc' ? 1 : -1;
        const va = a.t.lowData ? null : a.t.gapPct, vb = b.t.lowData ? null : b.t.gapPct;
        if (va === null && vb === null) return a.t.name.localeCompare(b.t.name, 'tr');
        if (va === null) return 1;
        if (vb === null) return -1;
        return (va - vb) * dir;
      });
  }

  function renderList() {
    const items = filteredTeachers();
    $('search-count').textContent = state.search || state.branch ? `${items.length} öğretmen bulundu` : `${items.length} öğretmen`;
    $('teacher-list').replaceChildren(...(items.length ? items.map(({ t, why }) => el('li', {},
      el('button', { type: 'button', role: 'option', 'aria-selected': state.view === 'teacher' && state.teacher === t.name ? 'true' : 'false', onclick: () => openTeacher(t.name) },
        el('span', { class: 'name' }, t.name),
        el('span', { class: 'chip' }, t.gapPct === null ? '' : el('span', { class: 'delta ' + (t.gapPct > 0.05 ? 'up' : t.gapPct < -0.05 ? 'down' : 'flat') }, (t.gapPct > 0.05 ? '▲ ' : t.gapPct < -0.05 ? '▼ ' : '') + pts(t.gapPct).replace(' puan', ''))),
        el('span', { class: 'sub' }, `${t.branch} · ${t.classes.length} şube`, t.lowData ? el('span', { class: 'op-low', title: 'Tek şube–ders ya da tek deneme: karşılaştırma için az veri, sıralamaya katılmaz' }, 'az veri') : null),
        why ? el('span', { class: 'match' }, why) : null)))
      : [el('li', { class: 'op-empty-msg' }, 'Aramaya uyan öğretmen yok.')]));
    for (const [id, view] of [['tab-teacher', 'teacher'], ['show-all', 'all'], ['show-issues', 'issues']]) {
      $(id).setAttribute('aria-selected', String(state.view === view));
      $(id).tabIndex = state.view === view ? 0 : -1;
    }
    const selected = $('teacher-list').querySelector('[aria-selected="true"]');
    if (selected) selected.scrollIntoView({ block: 'nearest' });
    const count = state.model.issues.filter(i => i.level !== 'info').length;
    $('issue-count').textContent = count ? String(count) : '';
  }

  // ---------- Render ----------
  function render() {
    hideTip();
    const m = state.model;
    if (!m) return;
    renderList();
    const content = $('content');
    if (state.view === 'all') content.replaceChildren(allTeachersView());
    else if (state.view === 'issues') content.replaceChildren(issuesView());
    else {
      const t = m.teachers.find(x => x.name === state.teacher) || m.teachers[0];
      state.teacher = t.name;
      content.replaceChildren(teacherReport(t));
    }
    const hash = state.view === 'all' ? '#tum-ogretmenler' : state.view === 'issues' ? '#veri-kontrolu' : '#' + encodeURIComponent(state.teacher);
    if (location.hash !== hash) history.replaceState(null, '', hash);
  }

  function openTeacher(name) {
    state.view = 'teacher';
    state.teacher = name;
    writeJson(STORE_LAST, name);
    render();
    $('content').focus({ preventScroll: true });
    // Dar ekranda rapor listenin altında kalır: rapora kaydır.
    const top = $('content').getBoundingClientRect().top;
    if (top < 0 || (window.innerWidth <= 860 && top > window.innerHeight * 0.4)) $('content').scrollIntoView({ block: 'start', behavior: 'smooth' });
  }

  function printAll() {
    const list = filteredTeachers().map(x => x.t);
    const rootEl = $('print-root');
    rootEl.replaceChildren(...list.map(t => teacherReport(t, { print: true })));
    document.body.classList.add('printing-all');
    const done = () => { document.body.classList.remove('printing-all'); rootEl.replaceChildren(); window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    window.print();
  }

  // ---------- Data loading ----------
  // Soru sayıları sunucuda ortak tutulur; sunucu yoksa bu tarayıcıdaki kopya kullanılır.
  function questions() { return state.questions || readJson(STORE_Q) || {}; }

  function applyDataset(dataset, notice) {
    state.dataset = dataset;
    state.model = engine.derive(dataset, questions());
    const m = state.model;
    if (!m.teachers.some(t => t.name === state.teacher)) {
      const fromHash = decodeURIComponent(location.hash.slice(1));
      const last = readJson(STORE_LAST);
      state.teacher = m.teachers.some(t => t.name === fromHash) ? fromHash : m.teachers.some(t => t.name === last) ? last : m.teachers[0].name;
      if (fromHash === 'tum-ogretmenler') state.view = 'all';
      if (fromHash === 'veri-kontrolu') state.view = 'issues';
    }
    $('branch-filter').replaceChildren(el('option', { value: '' }, 'Tüm branşlar'), ...m.branches.map(b => el('option', { value: b }, b)));
    $('branch-filter').value = m.branches.includes(state.branch) ? state.branch : '';
    state.branch = $('branch-filter').value;
    $('data-status').textContent = `Kaynak: ${m.source} · ${m.trials.length ? m.trials[0] + '–' + m.trials[m.trials.length - 1] + '. denemeler' : 'deneme yok'} · ${m.teachers.length} öğretmen · yüklenme: ${dateFmt.format(new Date(dataset.savedAt || m.loadedAt))}${dataset.savedBy ? ' · ' + dataset.savedBy : ''}`;
    $('empty-state').hidden = true;
    $('dashboard').hidden = false;
    $('head-actions').hidden = false;
    if (notice) setNotice(notice);
    render();
  }

  function setNotice(notice) {
    $('update-box').replaceChildren(el('span', {}, notice), el('button', { type: 'button', 'aria-label': 'Kapat', onclick: () => { $('update-box').hidden = true; } }, '×'));
    $('update-box').hidden = false;
  }

  // ---------- Sunucudaki ortak veri ----------
  // Sunucu (server/server.js) giriş yapanlara ortak veriyi verir. Statik sunucuda (yerel deneme)
  // uç yoktur; o zaman tarayıcıdaki kopya kullanılır.
  const API = '/api/pano-verisi';
  const validData = d => d && d.version === 1 && Array.isArray(d.assignments) && d.assignments.length > 0;

  async function fetchFromServer() {
    try {
      const res = await fetch(API, { cache: 'no-store', credentials: 'same-origin', headers: { Accept: 'application/json' } });
      if (res.status === 200) { const d = await res.json(); return validData(d) ? { status: 'ok', data: d } : { status: 'bos' }; }
      if (res.status === 404 && /json/.test(res.headers.get('content-type') || '')) return { status: 'bos' };
      return { status: 'yok' };
    } catch { return { status: 'yok' }; }
  }

  async function saveToServer(dataset) {
    try {
      const res = await fetch(API, { method: 'PUT', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(dataset) });
      if (res.ok) return { ok: true, savedAt: (await res.json()).savedAt };
      return { ok: false, reason: res.status === 503 || res.status === 404 ? 'kapali' : 'hata' };
    } catch { return { ok: false, reason: 'hata' }; }
  }

  async function loadFile(file) {
    $('error-box').hidden = true;
    if (!file) return;
    if (!/\.xlsx$/i.test(file.name)) return showError('Lütfen .xlsx uzantılı Sınıf Ders Netleri dosyasını seç.');
    try {
      const workbook = await window.NetWorkbook.loadWorkbook(new Uint8Array(await file.arrayBuffer()));
      const dataset = engine.extract(workbook, file.name);
      const before = state.model;
      const after = engine.derive(dataset, questions());
      let notice = `${file.name} yüklendi: ${after.teachers.length} öğretmen, ${after.panels.length} şube–ders, ${after.trials.length} deneme.`;
      if (before) {
        const added = after.trials.filter(t => !before.trials.includes(t));
        const filled = after.panels.reduce((n, p) => n + p.points.length, 0) - before.panels.reduce((n, p) => n + p.points.length, 0);
        notice = added.length
          ? `Güncellendi: ${added.map(t => t + '.').join(', ')} deneme eklendi (${added.map(t => after.panels.filter(p => p.points.some(d => d.t === t)).length).join(', ')} şube–ders).`
          : `Güncellendi: yeni deneme yok${filled > 0 ? `, ${filled} yeni net değeri eklendi` : ''}.`;
      }
      writeJson(STORE_DATA, dataset);
      applyDataset(dataset, notice + ' Kaydediliyor…');
      const saved = await saveToServer(dataset);
      if (saved.savedAt) { dataset.savedAt = saved.savedAt; writeJson(STORE_DATA, dataset); }
      // Excel'in kendisi de son ana dosya olarak saklanır (araçlarda "son dosya" ve yedek için).
      if (saved.ok && (await depo.putFile('takip', file, file.name)).ok) $('download-master').hidden = false;
      setNotice(notice + (saved.ok ? ' Sunucuya kaydedildi; giriş yapan herkes bu veriyi görür.'
        : saved.reason === 'kapali' ? ' Sunucuda saklama kapalı; veri yalnızca bu tarayıcıda.'
        : ' Sunucuya kaydedilemedi, veri şimdilik yalnızca bu tarayıcıda. Bağlantını kontrol edip dosyayı yeniden yükle.'));
    } catch (err) {
      showError(err && err.message ? err.message : 'Dosya okunamadı.');
    }
  }

  function showError(message) {
    $('error-box').textContent = message;
    $('error-box').hidden = false;
  }

  // ---------- Questions dialog ----------
  function openQuestions() {
    const current = { ...engine.DEFAULT_QUESTIONS, ...questions() };
    const groups = {};
    for (const key of Object.keys(engine.DEFAULT_QUESTIONS)) {
      const [session, subject] = key.split('|');
      (groups[session] = groups[session] || []).push([key, subject]);
    }
    $('questions-grid').replaceChildren(...Object.entries(groups).map(([session, items]) => el('fieldset', {},
      el('legend', {}, session), items.map(([key, subject]) => el('label', {}, subject,
        el('input', { type: 'number', min: 1, max: 80, step: 1, 'data-key': key, value: current[key] }))))));
    $('questions-dialog').showModal();
  }
  function saveQuestions() {
    const custom = {};
    for (const input of $('questions-grid').querySelectorAll('input')) {
      const v = Number(input.value);
      if (Number.isFinite(v) && v > 0 && v !== engine.DEFAULT_QUESTIONS[input.dataset.key]) custom[input.dataset.key] = v;
    }
    state.questions = custom;
    writeJson(STORE_Q, custom);
    applyDataset(state.dataset, 'Soru sayıları kaydediliyor…');
    depo.putSettings({ sorular: custom }).then(ok => setNotice(ok
      ? 'Soru sayıları kaydedildi; başarı yüzdeleri herkes için yeniden hesaplandı.'
      : 'Soru sayıları yalnızca bu tarayıcıda kaydedildi (sunucuya ulaşılamadı).'));
  }

  // ---------- Sürümler ----------
  async function openVersions() {
    const list = $('versions-list');
    list.replaceChildren(el('li', { class: 'op-empty-msg' }, 'Yükleniyor…'));
    $('versions-dialog').showModal();
    let versions = null;
    try {
      const res = await fetch(API + '/surumler', { cache: 'no-store', credentials: 'same-origin' });
      if (res.ok && /json/.test(res.headers.get('content-type') || '')) versions = (await res.json()).surumler;
    } catch { /* aşağıda bildirilir */ }
    if (!versions) return list.replaceChildren(el('li', { class: 'op-empty-msg' }, 'Sürümler alınamadı (sunucuda saklama kapalı olabilir).'));
    if (!versions.length) return list.replaceChildren(el('li', { class: 'op-empty-msg' }, 'Henüz kayıtlı sürüm yok.'));
    const current = state.dataset?.savedAt || versions[0].zaman;
    list.replaceChildren(...versions.map(v => el('li', {},
      el('div', {}, el('strong', {}, dateFmt.format(new Date(v.zaman))),
        el('span', {}, `${v.kaynak} · ${v.ogretmen} öğretmen · ${v.denemeler?.length ? v.denemeler[0] + '–' + v.denemeler[v.denemeler.length - 1] + '. deneme' : 'deneme yok'} · ${v.kaydeden}`)),
      v.zaman === current ? el('span', { class: 'op-pill' }, 'Şu an') : el('button', { type: 'button', class: 'btn-ghost', onclick: () => restoreVersion(v) }, 'Geri yükle'))));
  }
  async function restoreVersion(v) {
    if (!confirm(`${dateFmt.format(new Date(v.zaman))} tarihli sürüm (${v.kaynak}) geri yüklensin mi? Pano herkes için bu sürüme döner.`)) return;
    try {
      const res = await fetch(API + '/geri-al', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: v.id }) });
      if (!res.ok) throw new Error();
      const remote = await fetchFromServer();
      if (remote.status !== 'ok') throw new Error();
      writeJson(STORE_DATA, remote.data);
      $('versions-dialog').close();
      applyDataset(remote.data, `${dateFmt.format(new Date(v.zaman))} tarihli sürüm geri yüklendi.`);
    } catch {
      alert('Sürüm geri yüklenemedi. Sayfayı yenileyip tekrar dene.');
    }
  }

  // ---------- Events ----------
  const fileInput = $('excel-file');
  $('dropzone').addEventListener('click', () => fileInput.click());
  $('update-excel').addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', () => { loadFile(fileInput.files[0]); fileInput.value = ''; });
  document.addEventListener('dragover', e => { if ([...(e.dataTransfer?.types || [])].includes('Files')) { e.preventDefault(); $('dropzone').classList.add('dragging'); } });
  document.addEventListener('dragleave', e => { if (!e.relatedTarget) $('dropzone').classList.remove('dragging'); });
  document.addEventListener('drop', e => { e.preventDefault(); $('dropzone').classList.remove('dragging'); loadFile(e.dataTransfer.files[0]); });
  $('search').addEventListener('input', e => { state.search = e.target.value; renderList(); });
  $('search').addEventListener('keydown', e => {
    if (e.key === 'Enter') { const first = filteredTeachers()[0]; if (first) openTeacher(first.t.name); }
    if (e.key === 'Escape') { e.target.value = ''; state.search = ''; renderList(); }
  });
  $('branch-filter').addEventListener('change', e => { state.branch = e.target.value; render(); });
  $('tab-teacher').addEventListener('click', () => { state.view = 'teacher'; render(); });
  $('show-all').addEventListener('click', () => { state.view = 'all'; render(); });
  $('show-issues').addEventListener('click', () => { state.view = 'issues'; render(); });
  const tabs = ['tab-teacher', 'show-all', 'show-issues'].map($);
  tabs.forEach((tab, i) => tab.addEventListener('keydown', e => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const next = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
    next.focus(); next.click();
  }));
  $('list-sort').addEventListener('change', e => { state.listSort = e.target.value; renderList(); });
  $('open-versions').addEventListener('click', openVersions);
  $('open-questions').addEventListener('click', openQuestions);
  $('questions-reset').addEventListener('click', () => {
    for (const input of $('questions-grid').querySelectorAll('input')) input.value = engine.DEFAULT_QUESTIONS[input.dataset.key];
  });
  $('questions-dialog').addEventListener('close', () => { if ($('questions-dialog').returnValue === 'save') saveQuestions(); });
  $('toggle-guide').addEventListener('click', () => {
    const open = $('guide-drawer').hidden;
    $('guide-drawer').hidden = !open;
    $('toggle-guide').setAttribute('aria-expanded', String(open));
  });
  document.addEventListener('keydown', e => {
    if (e.key === '/' && document.activeElement?.tagName !== 'INPUT' && !$('dashboard').hidden) { e.preventDefault(); $('search').focus(); }
  });

  // ---------- Boot ----------
  // Sırayla: sunucudaki ortak veri → (sunucu boşsa) bu tarayıcıdaki kopya, sunucuya da kaydedilir → Excel yükleme ekranı.
  (async () => {
    const local = readJson(STORE_DATA);
    const [remote, settings] = await Promise.all([fetchFromServer(), depo.getSettings()]);
    if (settings && settings.sorular) { state.questions = settings.sorular; writeJson(STORE_Q, settings.sorular); }
    depo.list().then(files => { if (files && files.takip) { $('download-master').hidden = false; $('download-master').title = 'Yedek: ' + depo.describe(files.takip); } });
    $('loading-state').hidden = true;
    try {
      if (remote.status === 'ok') {
        writeJson(STORE_DATA, remote.data);
        return applyDataset(remote.data, null);
      }
      if (validData(local)) {
        applyDataset(local, null);
        if (remote.status === 'bos') {
          const saved = await saveToServer(local);
          if (saved.ok) setNotice('Bu tarayıcıdaki veri sunucuya kaydedildi; artık giriş yapan herkes bu veriyle açar.');
        }
        return;
      }
    } catch { /* bozuk veri: yükleme ekranına düş */ }
    $('empty-state').hidden = false;
  })();
})();
