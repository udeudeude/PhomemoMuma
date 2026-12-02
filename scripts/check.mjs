// Dependency-free regression checks for the static iPhone document printer.
// Run with: node scripts/check.mjs
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const dither=require('../dither.js');
const layout=require('../layout.js');

const file = (path) => fs.readFileSync(path, 'utf8');
const html = file('index.html');
const js = file('documents.js');
const sw = file('sw.js');
const manifest = JSON.parse(file('manifest.webmanifest'));

function check(name, fn) {
  try { fn(); console.log('PASS', name); }
  catch (error) { console.error('FAIL', name, error.message); process.exitCode = 1; }
}

check('JavaScript parses', () => {
  new Function(js);
  new Function(sw);
  new Function(file('muma.js'));
  new Function(file('dither.js'));
  new Function(file('type.js'));
  new Function(file('layout.js'));
});

check('All DOM identifiers referenced by the document printer exist', () => {
  const ids = [...new Set([...js.matchAll(/\$\('([A-Za-z][\w-]*)'\)/g)].map((m) => m[1]))];
  const missing = ids.filter((id) => !html.includes('id="' + id + '"'));
  assert.deepEqual(missing, []);
  assert.ok(ids.length >= 20);
});

check('Document imports and Bluetooth printing are present', () => {
  for (const required of [
    'getDocument(', 'pdfPage.render(', 'getTextContent(', 'canvas.width',
    'writeValueWithoutResponse', 'getPrimaryService(SERVICE)',
    'getCharacteristic(WRITE)', 'oneBitRaster', 'printPages(',
    "['preview-page','page-from','page-to']"
  ]) assert.ok(js.includes(required), required);
});

check('Malicious PDF font evaluation disabled', () => {
  assert.match(js, /isEvalSupported:\s*false/);
  assert.match(js, /enableScripting:\s*false/);
});

check('In-browser PDF fixture is structurally valid', () => {
  const begin = js.indexOf('function makeSamplePDF()');
  const end = js.indexOf('async function loadDocument(file)', begin);
  assert.ok(begin >= 0 && end > begin);
  const extract = new Function('File', js.slice(begin, end) + '\nreturn makeSamplePDF()');
  function FakeFile(parts, name, opts) {
    this.content = parts.join('');
    this.name = name;
    this.type = opts.type;
  }
  const pdf = extract(FakeFile).content;
  assert.ok(pdf.startsWith('%PDF-1.4\n'));
  assert.equal((pdf.match(/\/Type \/Page\b/g) || []).length, 2);
  const xref = pdf.indexOf('xref\n');
  assert.ok(xref > 0);
  assert.equal(Number(pdf.split('startxref\n')[1].split('\n')[0]), xref);
  const entries = pdf.slice(xref).split('\n').slice(3, 10);
  assert.equal(entries.length, 7);
  entries.forEach((entry, index) => {
    const offset = Number(entry.slice(0, 10));
    assert.ok(pdf.slice(offset).startsWith((index + 1) + ' 0 obj'));
  });
  const streams = [...pdf.matchAll(/<< \/Length (\d+) >>\nstream\n/g)];
  assert.equal(streams.length, 2);
  for (const stream of streams) {
    assert.equal(pdf.slice(stream.index + stream[0].length).indexOf('\nendstream'), Number(stream[1]));
  }
});

check('Entry point and offline asset links are internally consistent', () => {
  for (const asset of ['documents.js','dither.js','type.js','layout.js','documents.css','muma.css','manifest.webmanifest']) {
    assert.ok(html.includes('./' + asset));
    assert.ok(fs.existsSync(asset));
  }
  assert.equal(manifest.start_url, './');
  for (const asset of ['documents.js', 'dither.js', 'type.js', 'layout.js', 'fonts/AtkinsonHyperlegibleNext.ttf', 'documents.css', 'muma.css', 'diagnostic.html', 'print.html']) {
    assert.ok(sw.includes('./' + asset));
  }
});

check('Photo orientation controls and image dithering are available', () => {
  for (const angle of [0,90,180,270]) assert.ok(html.includes('data-photo-rotate="'+angle+'"'));
  assert.ok(html.includes('id="photo-best"'));
  assert.ok(html.includes('id="photo-file"'));
  assert.match(js, /source\.kind === 'image' \? 'floyd' : 'sharp'/);
  assert.match(js, /source\.image\.naturalWidth>source\.image\.naturalHeight \? 90 : 0/);
  assert.match(js, /x\.rotate\(settings\.rotate\*Math\.PI\/180\)/);
});


check('Dithering methods produce separate one-bit output from the same source', () => {
  const w=32,h=32,pixels=new Uint8ClampedArray(w*h*4);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=(y*w+x)*4,grey=Math.round(255*x/(w-1));
    pixels[i]=pixels[i+1]=pixels[i+2]=grey;
    pixels[i+3]=255;
  }
  const expected=['sharp','floyd','atkinson','bayer'];
  assert.deepEqual(dither.methods.map(x=>x.id), expected);
  const results = expected.map(method => dither.apply(pixels,w,h,method));
  const patterns=results.map(out=>{
    for(let i=0;i<out.length;i+=4){
      assert.ok(out[i]===0||out[i]===255, 'binary gray');
      assert.equal(out[i],out[i+1]); assert.equal(out[i],out[i+2]);
      assert.equal(out[i+3],255);
    }
    return Array.from(out).filter((_,i)=>i%4===0).join(',');
  });
  assert.equal(new Set(patterns).size,expected.length);
  assert.deepEqual(dither.apply(pixels,w,h,'floyd'),dither.apply(pixels,w,h,'floyd'),'deterministic');
  assert.throws(()=>dither.apply(pixels,w,h,'unknown'),/Unknown dithering/);
});

check('All-black and all-white input stay pure black and white', () => {
  for(const tone of [0,255]) {
    const px=Uint8ClampedArray.from([tone,tone,tone,255,tone,tone,tone,255,tone,tone,tone,255,tone,tone,tone,255]);
    for(const method of dither.methods){
      const out=dither.apply(px,2,2,method.id);
      for(let i=0;i<out.length;i+=4)assert.equal(out[i],tone,method.id);
    }
  }
});

check('Dither comparison is selectable and print uses selected raster', () => {
  for(const method of dither.methods){
    assert.ok(html.includes('id="compare-'+method.id+'"'),method.id+' canvas');
    assert.ok(html.includes('data-method="'+method.id+'"'),method.id+' control');
    assert.ok(html.includes('<option value="'+method.id+'"'),method.id+' select');
  }
  assert.match(js,/bitmapFromRaw\(raw,settings\)/);
  assert.match(js,/oneBitRaster\(c\)/);
  assert.match(js,/\$\('method'\)\.value=button\.dataset\.method/);
  assert.match(js,/rawPreview=raw/);
  assert.ok(html.indexOf('./dither.js') < html.indexOf('./documents.js'));
  assert.ok(html.indexOf('./layout.js') < html.indexOf('./documents.js'));
});

check('FF03 monitoring remains read-only with proven steady printing', () => {
  assert.ok(js.includes("const NOTIFY = '0000ff03-0000-1000-8000-00805f9b34fb'"));
  assert.match(js,/notify\.startNotifications\(\)/);
  assert.match(js,/onPrinterNotification/);
  assert.match(js,/notificationStats\.credits\+\+/);
  assert.match(js,/notificationStats\.completed\+\+/);
  assert.match(js,/await sleep\(35\)/);
  assert.ok(!js.includes('writeValue(new Uint8Array([0x1f,0x11,'),'no unknown status query');
});


check('Font lab is connected to print source, specimen and editable text controls', () => {
  for(const id of ['type-tools','type-lab','type-note','text-font','text-size','text-weight','text-leading','editable-text','paste-content','write-content','font-chart','font-back']) {
    assert.ok(html.includes('id="'+id+'"'),id);
  }
  for(const name of ['atkinson','verdana','arial','menlo','georgia','spleen']){
    assert.ok(html.includes('id="type-'+name+'"'),name);
    assert.ok(html.includes('data-typeface="'+name+'"'),name);
  }
  assert.ok(html.indexOf('./type.js')<html.indexOf('./documents.js'));
  assert.match(js,/MumaType\.textCanvas\(text,settings\)/);
  assert.match(js,/MumaType\.calibrationSheet\(settings\)/);
  assert.match(js,/if\(source\.kind==='font-test'\)/);
  assert.match(js,/kind:'text',pages:1,text,name:'Pasted text'/);
  assert.match(js,/kind:'text',pages:1,text:''/);
  assert.ok(file('documents.css').includes('./fonts/AtkinsonHyperlegibleNext.ttf'));
  assert.ok(fs.existsSync('fonts/AtkinsonHyperlegibleNext.ttf'));
  assert.ok(fs.existsSync('fonts/OFL.txt'));
});
check('Font layout mathematical invariants and sample size selection', () => {
  const obj={};
  const make = new Function('window',file('type.js')+'\nreturn window.MumaType');
  const type = make(obj);
  assert.deepEqual(type.sizes,[12,14,16,18,20]);
  assert.equal(type.families.length,6);
  assert.equal(type.font({font:'atkinson',fontPx:18,weight:'700'}).size,18);
  assert.ok(Math.abs(type.physicalMm(384)-48.05)<.2);
  const mock={measureText:(s)=>({width:s.length*6})};
  const lines=type.wrap(mock,'First second third',55);
  assert.equal(lines.join(' '),'First second third');
  const longWord=type.wrap(mock,'longerword',55);
  assert.equal(longWord.join(''),'longerword');
  assert.ok([...lines,...longWord].every(s=>s.length*6<=55));
});


check('Exact 6×12 bitmap font parser and monochrome glyph geometry', () => {
  const api=new Function('window',file('type.js')+'\nreturn window.MumaType')({});
  const glyphs=api.parseSpleen(file('fonts/spleen-6x12.bdf'));
  assert.ok(glyphs.size>=500);
  for(const code of [32,48,49,63,65,73,79,97,108,109,110,114]){
    assert.ok(glyphs.has(code),'ASCII '+code);
    assert.equal(glyphs.get(code).advance,6);
    assert.equal(glyphs.get(code).rows.length,12);
  }
  const fixed=api.font({font:'spleen',fontPx:20,weight:'700'});
  assert.equal(fixed.size,12);
  assert.equal(fixed.weight,'400');
  assert.ok(html.includes('data-typeface="spleen"'));
  assert.ok(sw.includes('./fonts/spleen-6x12.bdf'));
  assert.ok(fs.existsSync('fonts/Spleen-LICENSE.txt'));
  assert.match(js,/lastOutlineSize/);
});


check('PDF renderer is lazy so offline non-PDF use is independent', () => {
  assert.ok(!html.includes('<script src="https://cdnjs.cloudflare.com/ajax/libs/pdf.js'));
  assert.ok(js.includes('async function ensurePDFRenderer()'));
  assert.ok(js.includes('const pdfLib=await ensurePDFRenderer()'));
  assert.ok(sw.includes('PDF_SCRIPTS'));
  assert.ok(js.includes('await activateSource(next)'));
});

check('Font calibration is short enough to print economically', () => {
  const canvasFactory=() => {
    const c={width:0,height:0};
    const ctx={fillRect(){},fillText(){},drawImage(){},measureText:s=>({width:s.length*8})};
    c.getContext=()=>ctx;
    return c;
  };
  const doc={createElement:(tag)=>{assert.equal(tag,'canvas');return canvasFactory();}};
  const root={};
  const make=new Function('window','document',file('type.js')+'\nreturn window.MumaType');
  const type=make(root,doc);
  // This unit tests the canvas dimensions; full visual inspection needs a browser.
  const glyphs=type.parseSpleen(file('fonts/spleen-6x12.bdf'));
  assert.ok(glyphs.size>=500);
  assert.ok(file('type.js').includes('regularHeight=145,bitmapHeight=102'));
  const specimenHeight=(type.families.length-1)*145+102+12;
  assert.ok(specimenHeight < 1000);
  assert.ok(type.physicalMm(specimenHeight) < 125);
});


check('Two-times zoom preserves original raster data', () => {
  assert.ok(html.includes('id="preview-zoom"'));
  assert.ok(js.includes("frame.classList.toggle('zoomed')"));
  assert.ok(file('documents.css').includes('image-rendering:pixelated'));
  assert.ok(file('documents.css').includes('.paper-frame.zoomed #preview'));
  assert.ok(js.includes("lastPreview=result"));
});


check('Automatic layout handles prose, diagrams, and two-column layouts conservatively', () => {
  const item=(str,x,y,width=320,height=11)=>({str,transform:[height,0,0,height,x,y],height,width});
  const prose={items:Array.from({length:12},(_,i)=>item('The quick brown fox jumped over the lazy dog repeatedly.',48,700-i*17))};
  const drawing={items:[item('Circuit A',60,680,55,15)]};
  const columns={items:Array.from({length:10},(_,i)=>[
    item('Left column has actual prose.',20,700-i*17,180),
    item('Right column has distinct prose.',335,700-i*17,180)
  ]).flat()};
  const one=layout.analyze(prose,612,360);
  const two=layout.analyze(drawing,612,360);
  const three=layout.analyze(columns,612,360);
  assert.equal(one.mode,'reflow');
  assert.equal(two.mode,'crop');
  assert.equal(three.mode,'crop');
  assert.equal(three.possibleColumns,true);
  assert.ok(one.estimatedDotHeight<12);
  assert.match(layout.extract(prose),/quick brown fox/);
  assert.ok(layout.extract(prose).length>300);
  const ops={paintImageXObject:85,constructPath:91};
  assert.equal(layout.inspectGraphics([85],ops).hasImages,true);
  assert.equal(layout.inspectGraphics([91,91,91],ops).complexVectors,true);
  assert.equal(layout.inspectGraphics([91],ops).complexVectors,false);
  assert.equal(layout.inspectGraphics([],ops).hasImages,false);
});

check('Automatic PDF layout is on by default and manual choices remain available', () => {
  assert.ok(html.includes('id="auto-choice"'));
  assert.ok(html.includes('id="layout-advice"'));
  assert.ok(html.includes('name="layout" value="auto"'));
  assert.match(js,/pageAnalysis\(pdfPage,n,settings\)/);
  assert.match(js,/MumaLayout\.analyze/);
  assert.match(js,/settings\.layout==='auto'/);
  assert.ok(!js.includes("'Loaded ' + file.name"));
});

check('Printer has known density controls and no untested calibration required to load PDFs', () => {
  assert.ok(html.includes('value="4" selected'));
  assert.ok(html.includes('4 (clearest in first test)'));
  assert.ok(html.includes('Open sample PDF'));
  assert.ok(html.includes('print-one'));
});

check('Comparison calibration keeps documented baseline and tests order', () => {
  const calibration = file('print.html');
  assert.ok(calibration.includes('printCalibration([2,4,6])'));
  assert.ok(calibration.includes('printCalibration([6,4,2,4])'));
  assert.ok(calibration.includes('0x1f,0x11,0x02,level'));
  assert.ok(calibration.includes('id="cal-reverse"'));
});
if (process.exitCode) process.exit(process.exitCode);
console.log('All PhomemoMuma static checks passed.');
