// Synthetic data only. Run: npm install --no-save playwright && node tests/engine.test.cjs
const { chromium } = require('playwright');
const { pathToFileURL } = require('node:url');
const path = require('node:path');

(async () => {
  const browser = await chromium.launch({headless:true,...(process.env.BROWSER_EXECUTABLE?{executablePath:process.env.BROWSER_EXECUTABLE}:{})});
  try {
    const page = await browser.newPage();
    await page.goto(pathToFileURL(path.resolve(__dirname,'../index.html')).href);
    const results = await page.evaluate(async () => {
      const engine = window.YKSNetEngine;
      const ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
      const assert = (ok,message) => {if(!ok)throw new Error(message);};
      const source = new JSZip();
      const names = ['MF','TM','TYT'];
      const headers = [
        ['TÜRKÇE','MATEMATİK','GEOMETRİ','FİZİK','KİMYA','BİYOLOJİ'],
        ['TÜRKÇE','TARİH','COĞ','FELSEFE','MAT 1','GEO'],
        ['TÜRKÇE','TARİH','COĞ','FELSEFE','MAT 1','GEO','FİZİK','KİMYA','BİYO']
      ];
      const text = (ref,value) => `<c r="${ref}" t="inlineStr"><is><t>${value}</t></is></c>`;
      const row = (r,cls,trial,values) => `<row r="${r}">${cls?text('A'+r,cls):''}${text('B'+r,trial+'. DENEME')}${values.map((v,i)=>`<c r="${String.fromCharCode(67+i)}${r}"><v>${v}</v></c>`).join('')}</row>`;
      source.file('xl/workbook.xml',`<workbook xmlns="${ns}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${names.map((n,i)=>`<sheet name="${n}" sheetId="${i+1}" r:id="rId${i+1}"/>`).join('')}</sheets></workbook>`);
      source.file('xl/_rels/workbook.xml.rels',`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${names.map((n,i)=>`<Relationship Id="rId${i+1}" Target="worksheets/sheet${i+1}.xml"/>`).join('')}</Relationships>`);
      names.forEach((n,i)=>source.file(`xl/worksheets/sheet${i+1}.xml`,`<worksheet xmlns="${ns}"><sheetData><row r="3">${headers[i].map((h,j)=>text(String.fromCharCode(67+j)+'3',h)).join('')}</row>${row(6,'12 '+n+' A',2,headers[i].map((_,j)=>102+j))}${row(7,null,1,headers[i].map((_,j)=>j===2?0:j===3?-0.25:12+j))}</sheetData></worksheet>`));
      const sourceBytes = await source.generateAsync({type:'uint8array'});
      const target = await JSZip.loadAsync(engine.templateBytes());
      const paths = ['xl/worksheets/sheet1.xml','xl/worksheets/sheet2.xml','xl/worksheets/sheet3.xml','xl/worksheets/sheet4.xml'];
      // Change only test values; keep embedded template styles and layout.
      function replaceCell(xml,ref,body){
        const re=new RegExp('<((?:[\\w.-]+:)?c)\\b([^>]*\\br="'+ref+'"[^>]*?)(?:/>|>[\\s\\S]*?</\\1>)');
        assert(re.test(xml),'Fixture cell missing: '+ref);
        return xml.replace(re,(whole,tag,attrs)=>'<'+tag+attrs.replace(/\s+t="[^"]*"/g,'')+'>'+body.replace(/<(\/?)(v|f|is|t)\b/g,(_,slash,name)=>'<'+slash+tag.slice(0,-1)+name)+'</'+tag+'>');
      }
      let turkce = await target.file(paths[0]).async('string');
      for(const [ref,body] of [['B3','<v>999</v>'],['C3','<f>IF(1=1,&quot;&quot;,1)</f>'],['B4','<v>0</v>'],['C4','<is><t>Manuel</t></is>']]) {
        turkce=replaceCell(turkce,ref,body);
      }
      target.file(paths[0],turkce);
      let fen = await target.file(paths[3]).async('string');
      fen=replaceCell(fen,'B8','<v>888</v>'); // Unsupported MF/TM subject combination must also survive.
      target.file(paths[3],fen);
      const original={};
      for(const [name,file] of Object.entries(target.files))if(!file.dir)original[name]=await file.async('string');
      const prepared=await engine.prepare(sourceBytes,await target.generateAsync({type:'uint8array'}));
      assert(prepared.summary.preserved===5,'Existing numbers, zero, text and blank-result formula must be preserved: '+JSON.stringify(prepared.summary));
      const blob=await prepared.generate();
      const exported=await JSZip.loadAsync(await blob.arrayBuffer());
      const sheetXml={};
      for(const p of paths)sheetXml[p]=await exported.file(p).async('string');
      const doc = p => new DOMParser().parseFromString(sheetXml[p],'application/xml');
      const value = (p,ref) => Array.from(doc(p).getElementsByTagNameNS(ns,'c')).find(c=>c.getAttribute('r')===ref)?.getElementsByTagNameNS(ns,'v')[0]?.textContent;
      assert(value(paths[0],'B3')==='999','Existing value overwritten');
      assert(value(paths[0],'B4')==='0','Existing zero overwritten');
      assert(value(paths[3],'B8')==='888','Unsupported existing value removed');
      assert(value(paths[1],'B3')==='13'&&value(paths[1],'C3')==='103','Trial/class/subject keys must handle reversed source trial order');
      assert(value(paths[1],'D3')==='0','Source zero not copied');
      assert(value(paths[3],'B3')==='-0.25','Source negative not copied');
      const cellNodes = xml => new Map(Array.from(xml.matchAll(/<((?:[\w.-]+:)?c)\b[^>]*\br="([A-Z]+\d+)"[^>]*?(?:\/>|>[\s\S]*?<\/\1>)/g),m=>[m[2],m[0]]));
      let added=0;
      for(const [name,xml] of Object.entries(original)) {
        const after=await exported.file(name).async('string');
        if(!paths.includes(name)){assert(after===xml,'Non-worksheet package part changed: '+name);continue;}
        const beforeCells=cellNodes(xml),afterCells=cellNodes(after);
        let normalized=after;
        for(const [ref,node] of afterCells) {
          const previous=beforeCells.get(ref);
          if(node===previous)continue;
          assert(!/<(?:[\w.-]+:)?(?:v|is|f)\b/.test(previous||''),'Occupied cell changed: '+name+'!'+ref);
          const attributes = s => s.match(/^<(?:[\w.-]+:)?c\b([^>]*?)(?:\/?>)/)[1];
          assert(attributes(node)===attributes(previous),'Cell style/attributes changed: '+ref);
          normalized=normalized.replace(node,previous);
          added++;
        }
        assert(normalized===xml,'Worksheet layout or untouched cells changed: '+name);
      }
      assert(added===prepared.summary.filled,'Filled count must describe new cells only');
      const repeat=await engine.prepare(sourceBytes,new Uint8Array(await blob.arrayBuffer()));
      assert(repeat.summary.filled===0&&repeat.patches.size===0,'Second import must be a successful no-op');
      // Excel may omit an empty numeric cell entirely. Inserting it must not serialize the rest of the sheet.
      const omitted=await JSZip.loadAsync(engine.templateBytes());
      const math=await omitted.file(paths[1]).async('string');
      omitted.file(paths[1],math.replace(cellNodes(math).get('B3'),''));
      const omittedResult=await engine.prepare(sourceBytes,await omitted.generateAsync({type:'uint8array'}));
      const insertedZip=await JSZip.loadAsync(await (await omittedResult.generate()).arrayBuffer());
      const inserted=await insertedZip.file(paths[1]).async('string');
      assert(inserted.includes('<x:c r="B3"><x:v>13</x:v></x:c>'),'Omitted blank cell was not inserted');
      const parsed=new DOMParser().parseFromString(inserted,'application/xml');
      assert(!parsed.getElementsByTagName('parsererror').length,'Invalid worksheet XML after insertion');
      const refs=Array.from(parsed.getElementsByTagNameNS(ns,'c'),cell=>cell.getAttribute('r'));
      assert(refs.length===new Set(refs).size,'Duplicate cell addresses after insertion');
      // Equivalent worksheets using the default namespace must work as well.
      const unprefixed=await JSZip.loadAsync(engine.templateBytes());
      for(const p of paths)unprefixed.file(p,(await unprefixed.file(p).async('string')).replaceAll('xmlns:x=','xmlns=').replaceAll('<x:','<').replaceAll('</x:','</'));
      const plainResult=await engine.prepare(sourceBytes,await unprefixed.generateAsync({type:'uint8array'}));
      const plainZip=await JSZip.loadAsync(await (await plainResult.generate()).arrayBuffer());
      const plainMath=new DOMParser().parseFromString(await plainZip.file(paths[1]).async('string'),'application/xml');
      const plainCells=Array.from(plainMath.getElementsByTagNameNS(ns,'c'));
      assert(plainCells.find(c=>c.getAttribute('r')==='B3').getElementsByTagNameNS(ns,'v')[0].textContent==='13','Default namespace export failed');
      assert(plainCells.length===new Set(plainCells.map(c=>c.getAttribute('r'))).size,'Duplicate cells in default namespace export');
      // Okulun gerçek dosyası gibi: 3 deneme sütunlu ders blokları (MATEMATİK B–D, GEOMETRİ E–G).
      const wide=await JSZip.loadAsync(engine.templateBytes());
      const head=(xml,cols)=>{
        const r1=cols.map(([c,v])=>`<x:c r="${c}1" t="inlineStr"><x:is><x:t>${v}</x:t></x:is></x:c>`).join('');
        const r2=['A2','SINIFLAR'];
        return xml;
      };
      const sheetDoc=async p=>new DOMParser().parseFromString(await wide.file(p).async('string'),'application/xml');
      for(const [p,subjects] of [[paths[1],['MATEMATİK','GEOMETRİ']],[paths[2],['TARİH','COĞRAFYA','FELSEFE']],[paths[3],['FİZİK','KİMYA','BİYOLOJİ']],[paths[0],['TÜRKÇE']]]){
        const d=await sheetDoc(p);
        const rows=Array.from(d.getElementsByTagNameNS(ns,'row'));
        const put=(rowEl,ref,val,isText)=>{
          let c=Array.from(rowEl.getElementsByTagNameNS(ns,'c')).find(x=>x.getAttribute('r')===ref);
          if(!c){c=d.createElementNS(ns,rowEl.lookupPrefix(ns)?rowEl.lookupPrefix(ns)+':c':'c');c.setAttribute('r',ref);rowEl.append(c);}
          while(c.firstChild)c.firstChild.remove();
          c.removeAttribute('t');
          if(val===null)return;
          const pre=rowEl.lookupPrefix(ns)?rowEl.lookupPrefix(ns)+':':'';
          if(isText){c.setAttribute('t','inlineStr');const is=d.createElementNS(ns,pre+'is'),t=d.createElementNS(ns,pre+'t');t.textContent=val;is.append(t);c.append(is);}
          else{const v=d.createElementNS(ns,pre+'v');v.textContent=val;c.append(v);}
        };
        const sort=rowEl=>{const cs=Array.from(rowEl.getElementsByTagNameNS(ns,'c'));cs.sort((a,b)=>a.getAttribute('r').replace(/\d+/,'').padStart(3,' ').localeCompare(b.getAttribute('r').replace(/\d+/,'').padStart(3,' ')));cs.forEach(c=>rowEl.append(c));};
        const cols='BCDEFGHIJ'.split('');
        for(const rowEl of rows){
          const r=Number(rowEl.getAttribute('r'));
          for(const c of cols){
            const idx=cols.indexOf(c),subject=Math.floor(idx/3),trial=idx%3+1;
            if(subject>=subjects.length){put(rowEl,c+r,null);continue;}
            if(r===1)put(rowEl,c+r,trial===1?subjects[subject]:null,true);
            else if(r===2)put(rowEl,c+r,trial+'. DENEME',true);
            else put(rowEl,c+r,null);
          }
          rowEl.removeAttribute('spans');
          sort(rowEl);
        }
        const merges=d.getElementsByTagNameNS(ns,'mergeCells')[0];if(merges)merges.remove();
        wide.file(p,new XMLSerializer().serializeToString(d));
      }
      const wideBytes=await wide.generateAsync({type:'uint8array'});
      const widePrep=await engine.prepare(sourceBytes,wideBytes);
      assert(widePrep.summary.trials.join()==='1,2,3','Three trial columns must be detected: '+widePrep.summary.trials.join());
      const geo=widePrep.rows.find(r=>r.subjectKey==='geometri'&&r.classKey==='12MFA');
      assert(geo&&geo.trials.map(t=>t.cell).join()==='E3,F3,G3','Geometry must map to E–G: '+(geo&&geo.trials.map(t=>t.cell).join()));
      assert(geo.trials[0].value==='0'&&geo.trials[1].value==='104'&&geo.trials[2].value===null,'Geometry values by trial');
      // Dosyalar ters seçilirse yer değiştirilir.
      const swapped=await engine.prepare(wideBytes,sourceBytes);
      assert(swapped.swapped&&swapped.summary.filled===widePrep.summary.filled,'Swapped files must be detected');
      // Farklı dolu hücre: varsayılan korunur, seçenekle güncellenir.
      const filledOnce=new Uint8Array(await (await widePrep.generate()).arrayBuffer());
      const changedSrc=await JSZip.loadAsync(sourceBytes);
      const mf=await changedSrc.file('xl/worksheets/sheet1.xml').async('string');
      changedSrc.file('xl/worksheets/sheet1.xml',mf.replace('<c r="D7"><v>13</v>','<c r="D7"><v>15.5</v>'));
      const changedBytes=await changedSrc.generateAsync({type:'uint8array'});
      const keep=await engine.prepare(changedBytes,filledOnce);
      assert(keep.summary.differing===1&&keep.summary.updated===0&&keep.patches.size===0,'Differing cell must be kept by default');
      const over=await engine.prepare(changedBytes,filledOnce,{overwrite:true});
      assert(over.summary.updated===1,'Overwrite must update the differing cell');
      const overBook=await NetWorkbook.loadWorkbook(await (await over.generate()).arrayBuffer());
      assert(overBook.sheets['MATEMATİK'].cells.get('B3')==='15.5','Overwritten value');
      // Kaynakta olup hedefte sütunu olmayan deneme bildirilir.
      const src3=await JSZip.loadAsync(sourceBytes);
      const mf3=await src3.file('xl/worksheets/sheet1.xml').async('string');
      src3.file('xl/worksheets/sheet1.xml',mf3.replace('</sheetData>','<row r="8"><c r="B8" t="inlineStr"><is><t>3. DENEME</t></is></c><c r="C8"><v>30</v></c></row></sheetData>'));
      const t3=await engine.prepare(await src3.generateAsync({type:'uint8array'}),await target.generateAsync({type:'uint8array'}));
      assert(t3.summary.missingTrialColumns.some(x=>x.includes('3. deneme')),'Missing trial column must be reported');
      return {newValues:added,preserved:5,checks:"dynamic columns, swap, overwrite, missing trial column, "+'keyed matching, numbers/text/formulas/zero preservation, negative/zero import, exact layout/package preservation, repeat import, omitted cells'};
    });
    console.log('PASS',results);

    await page.goto(pathToFileURL(path.resolve(__dirname, '../sinif-netleri.html')).href);
    const transferResults = await page.evaluate(async () => {
      async function reportBytes(rows) {
        const zip = new JSZip();
        zip.file('xl/workbook.xml', '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Genel İstatistikler" sheetId="1" r:id="rId1"/></sheets></workbook>');
        zip.file('xl/_rels/workbook.xml.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>');
        const body = rows.map(([number, values]) => {
          const cells = values.map((value, i) => value === null ? '' :
            `<c r="${String.fromCharCode(65 + i)}${number}" t="inlineStr"><is><t>${value}</t></is></c>`);
          return `<row r="${number}">${cells.join('')}</row>`;
        }).join('');
        zip.file('xl/worksheets/sheet1.xml', `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${body}</sheetData></worksheet>`);
        return zip.generateAsync({type:'uint8array'});
      }
      const report = async rows => SinifNetleriEngine.readReport(await reportBytes(rows));
      const subjects = ['TÜRKÇE', 'MATEMATİK', 'FEN BİLİMLERİ', 'T.C. İNKILAP TARİHİ VE ATATÜRKÇÜLÜK', 'YABANCI DİL'];
      const legacy = await report([[2, ['ŞUBE', ...subjects]], [5, ['8 CÖ-A', '15.8', '16.5', '18.5', '8.5', '8.6']]]);
      const development = await report([
        [2, ['OKUL', 'ŞUBE', 'SINAV TARİHİ', 'SINAV', ...subjects.slice(0, 4), 'DİN KÜLTÜRÜ VE AHLAK BİLGİSİ', subjects[4], 'LGS']],
        [3, ['Örnek Okul', '8 CÖ-A', '06.12.2026', 'MABEM LGS-4, LGS', '15.8', '16.5', '18.5', '8.5', '7.2', '8.6', '75.1']],
        [4, [null, null, null, 'GENEL ORT.', '12.9']]
      ]);
      const yks = await report([
        [2, ['ŞUBE', 'TÜRKÇE(T)']],
        [3, ['12 TYT A', '20.5']],
        [5, [null, null, null, 'MABEM TYT-3']]
      ]);
      // Match the raw report layout shown in the videos, including unused columns and group labels.
      const rawSubjects = [
        'GEOMETRİ(T)', 'T.MATEMATİK(T)', 'FELSEFE(T)', 'TARİH(T)', 'COĞRAFYA(T)',
        'DİN KÜLTÜRÜ VE AHLAK BİLGİSİ(T)', 'TÜRKÇE(T)', 'TARİH-1(A)', 'COĞRAFYA-1(A)',
        'FİZİK(A)', 'KİMYA(A)', 'BİYOLOJİ(A)', 'MATEMATİK(A)', 'GEOMETRİ(A)',
        'FELSEFE GRUBU(A)', 'TARİH-2(A)', 'COĞRAFYA-2(A)', 'TÜRK DİLİ VE EDEBİYATI(A)',
        'KİMYA(T)', 'BİYOLOJİ(T)', 'FİZİK(T)', 'YKS'
      ];
      const rawYks = await reportBytes([
        [2, ['OKUL', 'ŞUBE', 'SINAV TARİHİ', 'SINAV', ...rawSubjects]],
        ...['12/12 TM-A', '12 MF-A', '12 TYT-A', '12 TS A', 'M MF-A'].map((label, index) =>
          [index + 3, ['Örnek Okul', label, '06.12.2026', 'Örnek TYT-AYT, YKS',
            ...rawSubjects.map((_, subject) => String(subject + 1 + index * 30))]])
      ]);
      const combined = await SinifNetleriEngine.readReport(rawYks);
      const target = SinifNetleriTemplate();
      const oldPreview = await SinifNetleriEngine.prepare(target, legacy, {LGS:4});
      const newPreview = await SinifNetleriEngine.prepare(target, development, {LGS:4});
      const combinedPreview = await SinifNetleriEngine.prepare(target, combined, {TYT:4, AYT:5});
      const combinedExport = await NetWorkbook.loadWorkbook(await (await combinedPreview.generate()).arrayBuffer());
      const legacyTarget = await JSZip.loadAsync(target);
      const book = legacyTarget.file('xl/workbook.xml');
      legacyTarget.file(book.name, (await book.async('string')).replace(/<x:sheet name="TS"[^>]+\/>/, ''));
      const legacyPreview = await SinifNetleriEngine.prepare(
        await legacyTarget.generateAsync({type:'uint8array'}), combined, {TYT:4, AYT:4}
      );
      // Long report nets are written with two decimals, a 0.00 format and the shared bold font;
      // nets already in the file are rounded and restyled too.
      const tytHeaders = ['TÜRKÇE(T)', 'TARİH(T)', 'COĞRAFYA(T)', 'FELSEFE(T)', 'T.MATEMATİK(T)', 'GEOMETRİ(T)', 'FİZİK(T)', 'KİMYA(T)', 'BİYOLOJİ(T)'];
      const longNet = await report([[2, ['ŞUBE', ...tytHeaders]], [3, ['12 TYT A', '19.694444444', ...tytHeaders.slice(1).map(() => '1')]], [5, [null, null, null, 'MABEM TYT-3']]]);
      const firstPass = await SinifNetleriEngine.prepare(target, longNet, {TYT:4});
      const firstBook = await NetWorkbook.loadWorkbook(await (await firstPass.generate()).arrayBuffer());
      const longCell = firstPass.changes[0].cell;
      const zipped = await JSZip.loadAsync(await (await firstPass.generate()).arrayBuffer());
      const tytPath = firstBook.sheets.TYT.path;
      const rawLong = (await zipped.file(tytPath).async('string')).replace(/(r="C\d+"[^>]*>(?:<x:f>[^<]*<\/x:f>)?<x:v>)19\.69(<\/x:v>)/, '$119.694444444$2');
      zipped.file(tytPath, rawLong);
      const secondPass = await SinifNetleriEngine.prepare(await zipped.generateAsync({type:'uint8array'}), longNet, {TYT:4});
      const secondBook = await NetWorkbook.loadWorkbook(await (await secondPass.generate()).arrayBuffer());
      const styleBook = NetWorkbook.createStyleBook(secondBook.stylesXml);
      const longStyle = secondBook.sheets.TYT.styleOf.get(longCell);

      // Complementary 12th + Mezun YKS reports merge cleanly; Mezun report wins on overlapping M TM-A,
      // and overwrite mode updates stale cells when a complementary report arrives later.
      const report12Bytes = await reportBytes([
        [2, ['OKUL', 'ŞUBE', 'SINAV TARİHİ', 'SINAV', ...rawSubjects]],
        [3, ['Örnek Okul', '12 TM-A', '06.12.2026', 'Örnek TYT-AYT, YKS', ...rawSubjects.map(() => '11')]],
        [4, ['Örnek Okul', '12 MF-A', '06.12.2026', 'Örnek TYT-AYT, YKS', ...rawSubjects.map(() => '12')]],
        [5, ['Örnek Okul', 'M TM-A', '06.12.2026', 'Örnek TYT-AYT, YKS', ...rawSubjects.map((_, i) => i === 6 ? '10.25' : '')]]
      ]);
      const reportMezunBytes = await reportBytes([
        [2, ['OKUL', 'ŞUBE', 'SINAV TARİHİ', 'SINAV', ...rawSubjects]],
        [3, ['Örnek Okul', 'M TM-A', '06.12.2026', 'Örnek TYT-AYT, YKS', ...rawSubjects.map((_, i) => i === 6 ? '20.89' : '5')]],
        [4, ['Örnek Okul', 'M MF-A', '06.12.2026', 'Örnek TYT-AYT, YKS', ...rawSubjects.map(() => '6')]]
      ]);
      const r12 = await SinifNetleriEngine.readReport(report12Bytes);
      const rMezun = await SinifNetleriEngine.readReport(reportMezunBytes);
      const only12Preview = await SinifNetleriEngine.prepare(target, [r12], {TYT:4, AYT:4});
      const mergedPreview = await SinifNetleriEngine.prepare(target, [r12, rMezun], {TYT:4, AYT:4});
      const mergedBook = await NetWorkbook.loadWorkbook(await (await mergedPreview.generate()).arrayBuffer());
      const after12Bytes = new Uint8Array(await (await only12Preview.generate()).arrayBuffer());
      const followupSafe = await SinifNetleriEngine.prepare(after12Bytes, [rMezun], {TYT:4, AYT:4});
      const followupOverwrite = await SinifNetleriEngine.prepare(after12Bytes, [rMezun], {TYT:4, AYT:4}, {overwrite:true});
      const overwriteBook = await NetWorkbook.loadWorkbook(await (await followupOverwrite.generate()).arrayBuffer());
      return {
        exam: development.numbers.LGS,
        classCount: development.classes.size,
        oldChanges: oldPreview.changes,
        newChanges: newPreview.changes,
        yksExam: yks.numbers.TYT,
        yksClassCount: yks.classes.size,
        rawYks: [...rawYks],
        combinedCells: combinedPreview.changes.length,
        tsValues: ['C9', 'F9', 'H10', 'I10', 'J10', 'K10', 'L10', 'M10'].map(ref => combinedExport.sheets.TS.cells.get(ref)),
        missingSheets: legacyPreview.missingSheets,
        legacyGroups: [...new Set(legacyPreview.changes.map(change => change.sheet))],
        longValue: firstBook.sheets.TYT.cells.get(longCell),
        roundedExisting: [secondPass.rounded, secondBook.sheets.TYT.cells.get(longCell)],
        longFormat: styleBook.numFmtOf(longStyle),
        longBold: styleBook.boldFont(styleBook.fontOf(longStyle)) === styleBook.fontOf(longStyle),
        missingMezunGroup: only12Preview.missingGroups,
        mergedResolutions: mergedPreview.resolutions,
        mergedUnmatched: mergedPreview.unmatched,
        mergedMznTmaTurkce: mergedBook.sheets.TM.cells.get('C53'),
        followupOverwritable: followupSafe.overwritable,
        followupUpdated: followupOverwrite.updated,
        overwriteMznTmaTurkce: overwriteBook.sheets.TM.cells.get('C53'),
        report12Bytes: [...report12Bytes],
        reportMezunBytes: [...reportMezunBytes]
      };
    });
    const assert = require('node:assert/strict');
    assert.equal(transferResults.exam, 4);
    assert.equal(transferResults.classCount, 1);
    assert.equal(transferResults.newChanges.length, 5);
    assert.deepEqual(transferResults.newChanges, transferResults.oldChanges);
    assert.equal(transferResults.yksExam, 3);
    assert.equal(transferResults.yksClassCount, 1);
    assert.equal(transferResults.combinedCells, 53);
    assert.deepEqual(transferResults.tsValues, ['97', '93', '108', '98', '99', '106', '107', '105']);
    assert.deepEqual(transferResults.missingSheets, ['TS']);
    assert.deepEqual(transferResults.legacyGroups, ['TYT', 'TM', 'MF']);
    assert.equal(transferResults.longValue, '19.69');
    assert.deepEqual(transferResults.roundedExisting, [1, '19.69']);
    assert.equal(transferResults.longFormat, 2);
    assert.equal(transferResults.longBold, true);
    assert.ok(transferResults.missingMezunGroup.some(g => g.group === 'Mezun'));
    assert.equal(transferResults.mergedResolutions.length, 1);
    assert.deepEqual(transferResults.mergedUnmatched, []);
    assert.equal(transferResults.mergedMznTmaTurkce, '20.89');
    assert.equal(transferResults.followupOverwritable, 1);
    assert.equal(transferResults.followupUpdated, 1);
    assert.equal(transferResults.overwriteMznTmaTurkce, '20.89');
    console.log('PASS two-decimal nets, rounding of existing nets, 0.00 format, bold font and 12+Mezun merge/overwrite');
    console.log('PASS legacy LGS and YKS, four YKS sections and distinct Tarih/Coğrafya/Felsefe mappings');

    await page.goto(pathToFileURL(path.resolve(__dirname, '../sinif-netleri.html')).href + '?sinav=yks');
    await page.locator('#report').setInputFiles({
      name: '12-MEZUN ŞUBE GELİŞİM RAPORU.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer: Buffer.from(transferResults.rawYks)
    });
    const tyt = page.locator('#trial-TYT');
    const ayt = page.locator('#trial-AYT');
    await tyt.fill('4');
    await page.locator('#choose-template').click();
    assert.equal(await ayt.isHidden(), true);
    await page.locator('#preview').click();
    await page.locator('#results').waitFor();
    assert.equal(await page.locator('.preview-group h3').count(), 7);
    assert.ok((await page.locator('.preview-group h3').allTextContents()).every(heading => heading.endsWith('4. deneme')));
    await page.locator('#separate-ayt').check();
    await ayt.fill('5');
    await page.locator('#preview').click();
    await page.locator('#results').waitFor();
    assert.ok((await page.locator('.preview-group h3').allTextContents()).includes('TS · AYT 5. deneme'));
    const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#export').click()]);
    assert.equal(download.suggestedFilename(), 'SINIF DERS NETLERİ.xlsx', 'dosya adı her denemede uzamaz');
    console.log('PASS shared and separate target trial selection and one Excel download');

    const targetBytes = await page.evaluate(() => [...SinifNetleriTemplate()]);
    await page.getByRole('link', {name:'12–Mezun YKS Aktarımı'}).click();
    await page.getByRole('heading', {name:'12–Mezun YKS Aktarımı', exact:true}).waitFor();
    assert.ok(await page.locator('#choose-template').isVisible());
    assert.ok(await page.locator('#choose-template').isEnabled());
    await page.locator('#report').setInputFiles({
      name: '12-MEZUN ŞUBE GELİŞİM RAPORU.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer: Buffer.from(transferResults.rawYks)
    });
    await page.locator('#trial-TYT').fill('4');
    assert.equal(await page.locator('#separate-ayt').count(), 0);
    assert.ok(await page.locator('#preview').isDisabled());
    await page.locator('#target').setInputFiles({
      name: 'SINIF DERS NETLERİ (2).xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer: Buffer.from(targetBytes)
    });
    await page.locator('#preview').click();
    await page.locator('#results').waitFor();
    assert.ok((await page.locator('.preview-group h3').allTextContents()).includes('TS · AYT 4. deneme'));
    const [guidedDownload] = await Promise.all([page.waitForEvent('download'), page.locator('#export').click()]);
    assert.equal(guidedDownload.suggestedFilename(), 'SINIF DERS NETLERİ (2).xlsx');
    console.log('PASS dedicated 12–Mezun navigation, required institution file and one shared trial');

    // UI flow: uploading 12th + Mezun reports together in 12-Mezun screen
    await page.locator('#report').setInputFiles([
      { name: '12-RAPOR.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from(transferResults.report12Bytes) },
      { name: 'MEZUN-RAPOR.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from(transferResults.reportMezunBytes) }
    ]);
    await page.waitForFunction(() => document.querySelectorAll('#report-list .report-entry').length === 2);
    assert.equal(await page.locator('#trial-TYT').count(), 1);
    await page.locator('#trial-TYT').fill('4');
    await page.locator('#preview').click();
    await page.locator('#results').waitFor();
    assert.ok((await page.locator('#warnings').textContent()).includes('Mezun raporu kullanılacak'));
    assert.ok((await page.locator('#report-list').textContent()).includes('Mezun'));
    console.log('PASS UI dual 12 + Mezun YKS report upload, template access and conflict note');
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
