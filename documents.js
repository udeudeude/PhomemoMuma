'use strict';
(() => {
const $ = (id) => document.getElementById(id);
const PRINT_WIDTH = 384;
const MAX_PAGE_HEIGHT = 9000;
const SERVICE = '0000ff00-0000-1000-8000-00805f9b34fb';
const WRITE = '0000ff02-0000-1000-8000-00805f9b34fb';
const NOTIFY = '0000ff03-0000-1000-8000-00805f9b34fb';
const PDF_WORKER = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
const PDF_SCRIPT = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
let pdfLoadPromise=null;
async function ensurePDFRenderer(){
  if(window.pdfjsLib)return window.pdfjsLib;
  if(!pdfLoadPromise){
    pdfLoadPromise=new Promise((resolve,reject)=>{
      const script=document.createElement('script');
      script.src=PDF_SCRIPT;
      script.async=true;
      script.onload=()=>window.pdfjsLib?resolve(window.pdfjsLib):reject(Error('PDF renderer did not initialize'));
      script.onerror=()=>reject(Error('PDF support is not cached. Connect once to load the PDF reader.'));
      document.head.appendChild(script);
    }).catch(error=>{pdfLoadPromise=null;throw error});
  }
  return pdfLoadPromise;
}
const preview = $('preview');
let source = null, device = null, writer = null, busy = false, abortRequested = false;
let previewSequence = 0, lastPreview = null, lastPreviewPage = 0, lastPreviewSettings = '';
let rawPreview = null, rawCache = null, compareExpanded = false;
let notificationsActive = false, notificationStats = {credits:0,completed:0,other:0};
let pendingCompletion = null;
let photoRotate = 0;
let priorSource = null;
let lastOutlineSize='18',lastOutlineWeight='700';
let displayedPDFLayout=null;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function log(s) { $('log').textContent += '\n' + s; }
function status(s) { $('message').textContent = s; }
function connected() { return !!(device && device.gatt && device.gatt.connected && writer); }
function feedback() {
  if(!connected()){ $('printer-feedback').textContent='Printer feedback: disconnected. Proven steady sending mode is retained.';return; }
  if(!notificationsActive){$('printer-feedback').textContent='Printer feedback unavailable in this browser. Printing still uses the proven steady mode.';return;}
  $('printer-feedback').textContent='Printer feedback: listening on FF03 · '+notificationStats.credits+' ready signals · '+notificationStats.completed+' completion signals. Printing speed is unchanged until verified on this M02.';
}
function onPrinterNotification(event) {
  const view=event.target.value;
  if(!view)return;
  const bytes=new Uint8Array(view.buffer,view.byteOffset,view.byteLength);
  if(bytes.length===2 && bytes[0]===1 && bytes[1]===1){
    notificationStats.credits++;
    if(notificationStats.credits===1)log('FF03 buffer-ready signal observed (01 01). Credits are monitored, not used to change speed.');
  }else if(bytes.length===3 && bytes[0]===0x1a && bytes[1]===0x0f && bytes[2]===0x0c){
    notificationStats.completed++;
    log('FF03 print-complete signal (1A 0F 0C), count '+notificationStats.completed);
    if(pendingCompletion && notificationStats.completed>=pendingCompletion.target) {
      status('Printer reported completion. Confirm appearance of the paper output.');
      pendingCompletion=null;
    }
  }else{
    notificationStats.other++;
    if(notificationStats.other<=6)log('FF03 other: '+Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join(' '));
  }
  feedback();
}
async function subscribePrinterStatus(service) {
  notificationsActive=false;
  notificationStats={credits:0,completed:0,other:0};
  try{
    const notify=await service.getCharacteristic(NOTIFY);
    if(!notify.properties.notify)throw Error('FF03 does not offer notifications');
    await notify.startNotifications();
    notify.addEventListener('characteristicvaluechanged',onPrinterNotification);
    notificationsActive=true;
    log('Subscribed to FF03 notifications (read-only observation).');
  }catch(e){
    log('FF03 notifications unavailable: '+errorText(e)+'. Printing remains available.');
  }
  feedback();
}
function options() {
  return {
    layout: document.querySelector('input[name="layout"]:checked').value,
    rotate: (source && source.kind === 'image') ? photoRotate : Number($('rotation').value),
    margin: Number($('margin').value),
    method: $('method').value,
    contrast: Number($('contrast').value),
    density: Number($('density').value),
    font: $('text-font').value,
    fontPx: Number($('text-size').value),
    weight: $('text-weight').value,
    leading: Number($('text-leading').value)
  };
}
function updateControls() {
  const loaded = !!source, canPrint = loaded && connected() && !busy;
  $('print-one').disabled = !canPrint;
  $('print-range').disabled = !canPrint;
  $('save-image').disabled = !lastPreview || busy;
  $('connect').disabled = busy;
  $('document-file').disabled = busy;
  $('photo-file').disabled = busy;
  $('photo-choose').disabled = busy;
  $('paste-content').disabled = busy;
  $('write-content').disabled = busy;
  $('font-chart').disabled = busy;
  $('cancel').hidden = !busy;
  $('connection-status').textContent = connected() ? 'Connected: ' + device.name : 'Not connected';
  $('print-one').textContent = busy ? 'Sending print data…' : (source && source.kind==='image' ? 'Print image' : 'Print this page');
  $('print-range').hidden = !!(source && source.pages === 1);
}
function errorText(e) { return e && (e.message || e.name) ? (e.message || e.name) : String(e); }
function pageNumber() {
  return Math.max(1, Math.min(source ? source.pages : 1, Number($('preview-page').value) || 1));
}
function setPages(count) {
  for (const id of ['preview-page','page-from','page-to']) {
    $(id).disabled = false; $(id).min = 1; $(id).max = count;
  }
  $('preview-page').value = 1;
  $('page-from').value = 1;
  $('page-to').value = count;
  $('page-summary').textContent = count + (count === 1 ? ' page.' : ' pages. Set the range to avoid printing more than you need.');
}
function blankPreview() {
  const c = preview.getContext('2d'); c.fillStyle = 'white'; c.fillRect(0,0,384,140);
  c.fillStyle = '#111827'; c.font = 'bold 19px sans-serif'; c.textAlign = 'center'; c.fillText('Choose a document',192,72);
}
function loadImage(file) {
  return new Promise((resolve,reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Image format is not supported by this browser.')); };
    img.src = url;
  });
}

function makeSamplePDF() {
  const streams = [
    [
      '0 0 0 rg',
      'BT /F1 23 Tf 60 714 Td (PhomemoMuma PDF Test) Tj ET',
      'BT /F1 12 Tf 60 675 Td (Page 1 of 2 - source size: US Letter) Tj ET',
      'BT /F1 12 Tf 60 640 Td (This line tests ordinary PDF text rendering.) Tj ET',
      'BT /F1 9 Tf 60 618 Td (This smaller text will be difficult to read if the full page is reduced.) Tj ET',
      '2 w 0 0 0 RG 60 575 m 552 575 l S',
      'BT /F1 13 Tf 60 540 Td (Try Whole page, then Trim blank margins.) Tj ET',
      'BT /F1 13 Tf 60 515 Td (Try Readable text for larger letters.) Tj ET'
    ].join('\n'),
    [
      '0 0 0 rg',
      'BT /F1 26 Tf 70 710 Td (Second PDF page) Tj ET',
      'BT /F1 14 Tf 70 668 Td (This confirms multipage navigation.) Tj ET',
      '2 w 0 0 0 RG 70 635 m 540 635 l S',
      'BT /F1 14 Tf 70 599 Td (Nothing is sent to the printer until Print.) Tj ET'
    ].join('\n')
  ];
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 6 0 R >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 7 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Length ' + streams[0].length + ' >>\nstream\n' + streams[0] + '\nendstream',
    '<< /Length ' + streams[1].length + ' >>\nstream\n' + streams[1] + '\nendstream'
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (let i=0;i<objects.length;i++) {
    offsets.push(pdf.length);
    pdf += (i+1)+' 0 obj\n'+objects[i]+'\nendobj\n';
  }
  const xref = pdf.length;
  pdf += 'xref\n0 '+(objects.length+1)+'\n0000000000 65535 f \n';
  for (let i=1;i<offsets.length;i++) pdf += String(offsets[i]).padStart(10,'0')+' 00000 n \n';
  pdf += 'trailer\n<< /Size '+(objects.length+1)+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n';
  return new File([pdf], 'PhomemoMuma-sample.pdf', {type:'application/pdf'});
}
async function loadDocument(file) {
  if (!file) return;
  if (busy) return;
  const sequence = ++previewSequence;
  status('Opening ' + file.name + '…');
  try {
    let next;
    if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
      const pdfLib=await ensurePDFRenderer();
      pdfLib.GlobalWorkerOptions.workerSrc = PDF_WORKER;
      const loading = pdfLib.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false, enableScripting: false });
      const pdf = await loading.promise;
      next = { kind:'pdf', pdf, pages:pdf.numPages, name:file.name };
    } else if (file.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp)$/i.test(file.name)) {
      next = { kind:'image', image:await loadImage(file), pages:1, name:file.name };
    } else if (file.type.startsWith('text/') || /\.(txt|md|csv)$/i.test(file.name)) {
      next = { kind:'text', text:await file.text(), pages:1, name:file.name };
    } else { throw new Error('Please choose a PDF, photograph, or plain text file.'); }
    if (sequence !== previewSequence) return;
    priorSource=null;
    await activateSource(next);
  } catch(e) { log('Open error: ' + errorText(e)); status('Could not open file: ' + errorText(e)); }
  updateControls();
}


async function activateSource(next) {
    source = next;
    lastPreview = null;
    rawPreview = null; rawCache = null;
    // Photographs use error diffusion; text and line art use crisp thresholding.
    $('method').value = source.kind === 'image' ? 'floyd' : 'sharp';
    compareExpanded = source.kind === 'image';
    $('dither-panel').hidden = false;
    $('comparison-grid').hidden = !compareExpanded;
    $('compare-toggle').textContent = compareExpanded ? 'Hide comparison' : 'Compare four methods';
    $('compare-toggle').setAttribute('aria-expanded', String(compareExpanded));
    $('compare-region').value = 'middle';
    updateComparisonSelection();
    // New photos preserve their existing upright orientation unless the user changes it.
    photoRotate = 0;
    refreshPhotoOrientation();
    $('photo-orientation').hidden = source.kind !== 'image';
    $('document-orientation').hidden = source.kind === 'image';
    $('page-selection').hidden = source.pages === 1;
    $('auto-choice').hidden = source.kind !== 'pdf';
    $('reflow-choice').hidden = source.kind !== 'pdf';
    $('layout-advice').hidden = source.kind !== 'pdf';
    displayedPDFLayout=null;
    // A PDF begins in conservative automatic mode. Images/text retain original page fit.
    document.querySelector('input[name="layout"][value="'+(source.kind==='pdf'?'auto':'fit')+'"]').checked = true;
    $('photo-choose').textContent = 'Choose photo';
    $('type-tools').hidden = !(source.kind === 'text' || (source.kind === 'pdf' && document.querySelector('input[name="layout"]:checked').value === 'reflow'));
    $('editable-text').hidden = source.kind !== 'text';
    $('edit-text-label').hidden = source.kind !== 'text';
    if (source.kind === 'text') $('editable-text').value = source.text;
    $('font-back').hidden = !priorSource;
    $('filename').textContent = source.name || 'Untitled';
    setPages(source.pages);
    log('Loaded ' + (source.name || 'Untitled') + ' (' + source.pages + ' pages)');
    status('File opened. Preparing monochrome print preview…');
    await updatePreview();
}

function refreshPhotoOrientation(){
  for(const button of document.querySelectorAll('[data-photo-rotate]')){
    const isCurrent=Number(button.dataset.photoRotate)===photoRotate;
    button.classList.toggle('active',isCurrent);
    button.setAttribute('aria-pressed',String(isCurrent));
  }
  const img=source && source.kind==='image' ? source.image : null;
  const original = img ? (img.naturalWidth>img.naturalHeight ? 'landscape' : img.naturalWidth<img.naturalHeight ? 'portrait' : 'square') : 'unknown';
  const note=photoRotate===0?'Upright (as photographed).':photoRotate===180?'Turned upside down.':photoRotate===90?'Turned clockwise to run along the paper.':'Turned counterclockwise to run along the paper.';
  $('photo-orientation-hint').textContent=img ? 'Source: '+img.naturalWidth+' × '+img.naturalHeight+' pixels ('+original+'). '+note : note;
}
function setPhotoRotation(degrees){
  if(!source || source.kind!=='image' || busy)return;
  photoRotate=degrees;
  refreshPhotoOrientation();
  updatePreview();
}

function sourceBoundingBox(canvas, crop) {
  if (!crop) return {x:0,y:0,w:canvas.width,h:canvas.height};
  const ctx = canvas.getContext('2d',{willReadFrequently:true});
  const {width:w,height:h} = canvas;
  const rgba = ctx.getImageData(0,0,w,h).data;
  let left=w, right=-1, top=h, bottom=-1;
  // Skip tiny specks by sampling at two-pixel intervals.
  for (let y=0;y<h;y+=2) for (let x=0;x<w;x+=2) {
    const i=(y*w+x)*4;
    if (rgba[i]<205 || rgba[i+1]<205 || rgba[i+2]<205) {
      if(x<left)left=x;if(x>right)right=x;if(y<top)top=y;if(y>bottom)bottom=y;
    }
  }
  if (right<left || bottom<top) return {x:0,y:0,w,h};
  const pad = Math.max(5,Math.round(w/90));
  left=Math.max(0,left-pad);top=Math.max(0,top-pad);
  right=Math.min(w,right+pad);bottom=Math.min(h,bottom+pad);
  return {x:left,y:top,w:Math.max(1,right-left),h:Math.max(1,bottom-top)};
}
function outputCanvasFromSource(raw,settings,crop,processed=true) {
  const box = sourceBoundingBox(raw,crop);
  const inner = PRINT_WIDTH - settings.margin*2;
  const scaledHeight = Math.max(1,Math.ceil(box.h * inner / box.w));
  const h = Math.max(55, scaledHeight + settings.margin*2 + 12);
  if(h>MAX_PAGE_HEIGHT)throw new Error('This page would exceed the safe length limit. Use another layout or crop the source.');
  const c = document.createElement('canvas'); c.width=PRINT_WIDTH;c.height=h;
  const ctx=c.getContext('2d',{willReadFrequently:true});
  ctx.fillStyle='white';ctx.fillRect(0,0,PRINT_WIDTH,h);
  ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
  ctx.drawImage(raw,box.x,box.y,box.w,box.h,settings.margin,settings.margin,inner,scaledHeight);
  return processed?monochrome(c,settings):c;
}
function monochrome(canvas,settings) {
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  const pixels=ctx.getImageData(0,0,canvas.width,canvas.height);
  const raster=window.MumaDither.apply(pixels.data,canvas.width,canvas.height,settings.method,settings.contrast);
  pixels.data.set(raster);
  ctx.putImageData(pixels,0,0);
  return canvas;
}
function bitmapFromRaw(raw,settings) {
  // Never mutate the source: all four methods must compare identical original pixels.
  const canvas=document.createElement('canvas');
  canvas.width=raw.width;canvas.height=raw.height;
  canvas.getContext('2d').drawImage(raw,0,0);
  return monochrome(canvas,settings);
}
function rawKey(n,settings) {
  return JSON.stringify([n,settings.layout,settings.rotate,settings.margin,settings.font,settings.fontPx,settings.weight,settings.leading,source&&source.kind==='text'?source.text.length:0]);
}
async function getRawPage(n,settings) {
  const key=rawKey(n,settings),nowSource=source;
  if(rawCache && rawCache.source===nowSource && rawCache.key===key)return rawCache.canvas;
  if(source && (source.kind==='text' || source.kind==='font-test' || (source.kind==='pdf' && (settings.layout==='reflow'||settings.layout==='auto')))) await window.MumaType.ready();
  const raw=await makePage(n,settings,false);
  if(source===nowSource)rawCache={source:nowSource,key,canvas:raw};
  return raw;
}
function updateComparisonSelection() {
  for(const button of document.querySelectorAll('[data-method]')) {
    button.setAttribute('aria-pressed',String(button.dataset.method===$('method').value));
  }
}
function renderComparison(raw,settings) {
  updateComparisonSelection();
  if($('dither-panel').hidden || !compareExpanded || !raw)return;
  const sample=document.createElement('canvas');
  sample.width=PRINT_WIDTH;sample.height=240;
  const sc=sample.getContext('2d',{willReadFrequently:true});
  sc.fillStyle='white';sc.fillRect(0,0,sample.width,sample.height);
  const region=$('compare-region').value;
  const offset=region==='top'?0:region==='bottom'?Math.max(0,raw.height-240):Math.max(0,Math.floor((raw.height-240)/2));
  const rows=Math.min(240,raw.height-offset);
  sc.drawImage(raw,0,offset,PRINT_WIDTH,rows,0,0,PRINT_WIDTH,rows);
  const original=sc.getImageData(0,0,PRINT_WIDTH,240);
  for(const item of window.MumaDither.methods){
    const canvas=$('compare-'+item.id);
    const context=canvas.getContext('2d',{willReadFrequently:true});
    const output=context.createImageData(PRINT_WIDTH,240);
    output.data.set(window.MumaDither.apply(original.data,PRINT_WIDTH,240,item.id,settings.contrast));
    context.putImageData(output,0,0);
  }
}
function wrappedLines(ctx,text,width) {
  const lines=[];
  for(const paragraph of text.replace(/\r/g,'').split('\n')){
    if(!paragraph.trim()){lines.push('');continue;}
    let line='';
    for(const word of paragraph.trim().split(/\s+/)){
      const next=line ? line+' '+word : word;
      if(ctx.measureText(next).width<=width){line=next;continue;}
      if(line){lines.push(line);line='';}
      for(const ch of word){
        if(line && ctx.measureText(line+ch).width>width){lines.push(line);line=ch;}
        else line+=ch;
      }
    }
    lines.push(line);
  }
  return lines;
}
function textCanvas(text,settings,processed=true) {
  const raw=window.MumaType.textCanvas(text,settings);
  return processed?monochrome(raw,settings):raw;
}
async function pageAnalysis(pdfPage,n,settings){
  if(!source || source.kind!=='pdf')return null;
  if(!source.analyses)source.analyses=new Map();
  const width=pdfPage.getViewport({scale:1,rotation:(pdfPage.rotate+settings.rotate)%360}).width;
  const key=JSON.stringify([n,width,settings.margin]);
  if(source.analyses.has(key))return source.analyses.get(key);
  const content=await pdfPage.getTextContent();
  const advice=window.MumaLayout.analyze(content,width,PRINT_WIDTH-settings.margin*2);
  advice.text=window.MumaLayout.extract(content);
  // Text alone cannot reveal photographs or diagrams embedded in a PDF.
  // Auto mode only discards original geometry after checking the operator list.
  if(advice.mode==='reflow'){
    try{
      if(typeof pdfPage.getOperatorList!=='function' || !window.pdfjsLib?.OPS)
        throw Error('Graphics inspection is not supported');
      const operations=await pdfPage.getOperatorList();
      const graphic=window.MumaLayout.inspectGraphics(operations.fnArray,window.pdfjsLib.OPS);
      if(!graphic.inspected)throw Error('No graphics information returned');
      advice.graphics=graphic;
      if(graphic.hasImages || graphic.complexVectors){
        advice.mode='crop';
        advice.reason='Images or substantial vector artwork detected. Keeping page geometry prevents losing illustrations; choose Readable text to override.';
      }
    }catch(e){
      advice.mode='crop';
      advice.reason='Could not safely inspect graphics. Keeping the original layout; choose Readable text if the page is prose-only.';
      log('Automatic graphics inspection: '+errorText(e));
    }
  }
  source.analyses.set(key,advice);
  return advice;
}
async function extractText(page){
  const content=await page.getTextContent();
  return window.MumaLayout.extract(content);
}
async function makePage(n,settings,processed=true) {
  if(!source)throw new Error('Choose a document first.');
  if(source.kind==='font-test') {const sheet=window.MumaType.calibrationSheet(settings);return processed?monochrome(sheet,settings):sheet;}
  if(source.kind==='text')return textCanvas(source.text,settings,processed);
  if(source.kind==='image'){
    const img=source.image,raw=document.createElement('canvas');
    let sw=img.naturalWidth,sh=img.naturalHeight;
    const scale=Math.min(1,1200/sw,2400/sh);
    sw=Math.max(1,Math.round(sw*scale));sh=Math.max(1,Math.round(sh*scale));
    const sideways=(settings.rotate%180)!==0;
    raw.width=sideways?sh:sw;raw.height=sideways?sw:sh;
    const x=raw.getContext('2d');
    x.fillStyle='white';x.fillRect(0,0,raw.width,raw.height);
    x.translate(raw.width/2,raw.height/2);x.rotate(settings.rotate*Math.PI/180);
    x.drawImage(img,-sw/2,-sh/2,sw,sh);
    return outputCanvasFromSource(raw,settings,settings.layout==='crop',processed);
  }
  const pdfPage=await source.pdf.getPage(n);
  const advice=(settings.layout==='auto'||settings.layout==='reflow')?await pageAnalysis(pdfPage,n,settings):null;
  const chosen=settings.layout==='auto'?(advice?.mode||'crop'):settings.layout;
  if(chosen==='reflow'){
    const text=advice?.text || await extractText(pdfPage);
    if(text.trim())return textCanvas(text,settings,processed);
    log('Page '+n+' has no selectable text; preserving layout instead.');
  }
  const rotation=(pdfPage.rotate+settings.rotate)%360;
  const base=pdfPage.getViewport({scale:1,rotation});
  const scale=Math.min(2.3,1100/base.width,2300/base.height);
  const viewport=pdfPage.getViewport({scale,rotation});
  const raw=document.createElement('canvas');
  raw.width=Math.ceil(viewport.width);raw.height=Math.ceil(viewport.height);
  const x=raw.getContext('2d',{alpha:false,willReadFrequently:true});
  x.fillStyle='white';x.fillRect(0,0,raw.width,raw.height);
  await pdfPage.render({canvasContext:x,viewport,background:'rgb(255,255,255)'}).promise;
  return outputCanvasFromSource(raw,settings,chosen==='crop',processed);
}
function showPreview(result,pageNum,settingsString,raw){
  rawPreview=raw;
  preview.width=result.width;preview.height=result.height;
  preview.getContext('2d').drawImage(result,0,0);
  lastPreview=result;lastPreviewPage=pageNum;lastPreviewSettings=settingsString;
  $('dimensions').textContent=result.width+' × '+result.height+' dots · ~'+(result.height*25.4/203).toFixed(1)+' mm paper';
  updateControls();
}
async function updatePreview() {
  if(!source || busy)return;
  const run=++previewSequence,n=pageNumber(),settings=options(),settingKey=JSON.stringify(settings);
  status('Rendering page '+n+'…');
  try {
    const raw=await getRawPage(n,settings);
    if(run!==previewSequence)return;
    const result=bitmapFromRaw(raw,settings);
    if(run!==previewSequence)return;
    showPreview(result,n,settingKey,raw);
    renderComparison(raw,settings);
    if(source.kind==='pdf'){
      const page=await source.pdf.getPage(n);
      const info=await pageAnalysis(page,n,settings);
      if(run!==previewSequence)return;
      const choice=settings.layout==='auto' ? info.mode : settings.layout;
      displayedPDFLayout=choice;
      $('type-tools').hidden = choice!=='reflow';
      $('layout-advice').hidden=false;
      $('layout-advice').textContent=(settings.layout==='auto'
        ? 'Automatic: '+(choice==='reflow'?'readable text':'trimmed original page')+'. '
        : 'Selected: '+(choice==='reflow'?'readable text':choice==='crop'?'trimmed original page':'whole original page')+'. ')
        + info.reason
        + (info.hasText?' Approximate smallest typical text: '+info.estimatedDotHeight+' dots after full-page reduction.':' Scanned pages usually need layout-preserving printing.');
    }else{$('type-tools').hidden = source.kind!=='text';$('layout-advice').hidden=true;}
    status('Ready: page '+n+' of '+source.pages+'.');
  }catch(e){if(run===previewSequence){status('Preview error: '+errorText(e));log('Preview error: '+errorText(e));}}
}
async function connectPrinter(){
  try{
    if(!navigator.bluetooth)throw new Error('Use Bluefy: this browser does not support Bluetooth printing.');
    device=await navigator.bluetooth.requestDevice({filters:[{namePrefix:'Mr.in_'},{namePrefix:'M02'},{namePrefix:'Phomemo'}],optionalServices:[SERVICE]});
    const server=await device.gatt.connect();
    const service=await server.getPrimaryService(SERVICE);
    writer=await service.getCharacteristic(WRITE);
    device.addEventListener('gattserverdisconnected',()=>{
      writer=null;notificationsActive=false;
      if(pendingCompletion){log('Disconnected before print-complete signal. Last page unconfirmed.');pendingCompletion=null;}
      log('Printer disconnected');updateControls();feedback();
    });
    log('Connected to '+device.name+' via FF00/FF02');
    await subscribePrinterStatus(service);
    status('Printer connected. Ready to print.');
  }catch(e){writer=null;status('Connection failed: '+errorText(e));log('Bluetooth error: '+errorText(e));}
  updateControls();feedback();
}
function oneBitRaster(c){
  const {width,height}=c;
  const data=c.getContext('2d',{willReadFrequently:true}).getImageData(0,0,width,height).data;
  const packed=new Uint8Array(48*height);
  for(let y=0;y<height;y++)for(let x=0;x<PRINT_WIDTH;x++)
    if(data[(y*PRINT_WIDTH+x)*4]<128)packed[y*48+(x>>3)]|=128>>(x&7);
  return packed;
}
async function printPages(first,last){
  if(!source||!connected()||busy)return;
  if(last<first){status('Last page must be after or equal to the first page.');return;}
  if(last-first+1>10&&!confirm('Print '+(last-first+1)+' pages? At this width that can use a lot of paper.'))return;
  busy=true;abortRequested=false;pendingCompletion=notificationsActive?{target:notificationStats.completed+(last-first+1)}:null;
  updateControls();
  const progress=$('progress');progress.hidden=false;progress.value=0;
  const settings=options(),count=last-first+1;
  let sent=0;
  async function send(bytes){
    for(let i=0;i<bytes.length;i+=20){
      if(abortRequested)throw new Error('Printing stopped by user; the current page may be incomplete.');
      if(!connected())throw new Error('Printer disconnected during transmission.');
      const chunk=bytes.slice(i,i+20);
      if(writer.writeValueWithoutResponse)await writer.writeValueWithoutResponse(chunk);
      else await writer.writeValue(chunk);
      sent+=chunk.length;
      await sleep(35);
    }
  }
  try{
    for(let n=first;n<=last;n++){
      if(abortRequested)break;
      status('Preparing page '+n+' of '+last+'…');
      const raw=await getRawPage(n,settings),c=bitmapFromRaw(raw,settings),raster=oneBitRaster(c);
      log('Page '+n+': '+PRINT_WIDTH+' × '+c.height+' at density '+settings.density);
      status('Sending page '+n+' of '+last+'…');
      await send(new Uint8Array([0x1b,0x40,0x1b,0x61,0x00,0x1f,0x11,0x02,settings.density]));
      for(let y=0;y<c.height;y+=240){
        const rows=Math.min(240,c.height-y);
        await send(new Uint8Array([0x1d,0x76,0x30,0x00,48,0,rows&255,rows>>8]));
        await send(raster.subarray(y*48,(y+rows)*48));
        progress.value=Math.round(((n-first)+(y+rows)/c.height)/count*98);
        if(y+rows<c.height)await sleep(350);
      }
      await send(new Uint8Array([0x1b,0x64,0x02,0x1f,0x11,0x08,0x1f,0x11,0x0e,0x1f,0x11,0x07,0x1f,0x11,0x09]));
      log('Sent page '+n+' ('+raster.length+' bitmap bytes)');
      if(n<last)await sleep(500);
    }
    if(!abortRequested){
      progress.value=100;
      if(pendingCompletion){
        if(notificationStats.completed>=pendingCompletion.target){
          status('Printer reported completion. Confirm appearance of the paper output.');
          pendingCompletion=null;
        }else status('Data sent. Waiting for M02 completion feedback; physical output not yet confirmed.');
      } else status('Data sent; no completion signal available. Check the physical print.');
      log('FF03 signals seen during job: '+notificationStats.credits+' ready, '+notificationStats.completed+' completed.');
    }else{pendingCompletion=null;status('Print sequence stopped.');}
  }catch(e){pendingCompletion=null;status('Printing stopped: '+errorText(e));log('Print error: '+errorText(e));}
  finally{
    busy=false;updateControls();
    setTimeout(()=>{progress.hidden=true;},2000);
  }
}
function savePreview(){
  if(!lastPreview)return;
  try{
    const a=document.createElement('a');
    a.download='PhomemoMuma-page-'+lastPreviewPage+'.png';
    a.href=lastPreview.toDataURL('image/png');
    document.body.appendChild(a);a.click();a.remove();
    status('Preview image prepared. Check Downloads in Bluefy or the Files app.');
  }catch(e){status('Image export failed: '+errorText(e));}
}
blankPreview();

async function showTypeLab(open=true) {
  $('type-lab').hidden=!open;
  if(!open)return;
  try {
    await window.MumaType.ready();
    for(const type of window.MumaType.families) {
      const c=$('type-'+type.id),context=c.getContext('2d',{willReadFrequently:true});
      const specimen=window.MumaType.specimen(type.id);
      const data=specimen.getContext('2d').getImageData(0,0,specimen.width,specimen.height);
      const mono=window.MumaDither.apply(data.data,specimen.width,specimen.height,'sharp',0);
      data.data.set(mono);
      context.putImageData(data,0,0);
    }
    updateTypefaceSelection();
  } catch(e){log('Font preview error: '+errorText(e));status('Font comparison failed: '+errorText(e))}
}
function updateTypefaceSelection(){
  const bitmap=$('text-font').value==='spleen';
  if(bitmap && !$('text-size').disabled){
    lastOutlineSize=$('text-size').value;lastOutlineWeight=$('text-weight').value;
    $('text-size').value='12';$('text-weight').value='400';
  }else if(!bitmap && $('text-size').disabled){
    $('text-size').value=lastOutlineSize;$('text-weight').value=lastOutlineWeight;
  }
  $('text-size').disabled=bitmap;$('text-weight').disabled=bitmap;
  for(const button of document.querySelectorAll('[data-typeface]'))
    button.setAttribute('aria-pressed',String(button.dataset.typeface===$('text-font').value));
  const px=Number($('text-size').value);
  $('type-note').textContent=bitmap?
    'Spleen is fixed at 6×12 dots: about '+Math.floor((384-2*Number($('margin').value))/6)+' monospaced characters per line, with a 1.50 mm cell. Its legibility needs a physical test.':
    px+' nominal printer dots ('+window.MumaType.physicalMm(px).toFixed(2)+' mm). Actual glyph height is smaller. Sizes 12–16 need confirmation on paper.';
  $('leading-value').textContent=Number($('text-leading').value).toFixed(2);
}
$('show-type-lab').addEventListener('click',()=>showTypeLab(true));
$('open-type-lab').addEventListener('click',()=>showTypeLab(true));
$('close-type-lab').addEventListener('click',()=>showTypeLab(false));
for(const button of document.querySelectorAll('[data-typeface]')){
  button.addEventListener('click',()=>{
    $('text-font').value=button.dataset.typeface;
    updateTypefaceSelection();
    updatePreview();
  });
}
$('font-chart').addEventListener('click',async()=>{
  if(!source || source.kind!=='font-test')priorSource=source;
  await activateSource({kind:'font-test',pages:1,name:'Small-font physical calibration (5 fonts × 5 sizes)'});
  $('font-back').hidden=!priorSource;
  status('Calibration chart ready. Connect the printer and print this one page to judge the smallest legible sizes.');
});
$('font-back').addEventListener('click',async()=>{
  if(!priorSource)return;
  const restore=priorSource;priorSource=null;
  await activateSource(restore);
});
$('write-content').addEventListener('click',async()=>{
  priorSource=null;
  await activateSource({kind:'text',pages:1,text:'',name:'Untitled text'});
  $('editable-text').focus();
  status('Type or paste text below; it will be rendered at the selected size in printer dots.');
});
$('editable-text').addEventListener('input',()=>{
  if(!source || source.kind!=='text')return;
  source.text=$('editable-text').value;
  rawCache=null;
  updatePreview();
});
$('paste-content').addEventListener('click',async()=>{
  if(!navigator.clipboard){
    status('Clipboard is unavailable. Choose Write text, then long-press and Paste.');
    return;
  }
  // Some iOS browsers expose Clipboard.read() but reject it; still try readText().
  if(typeof navigator.clipboard.read==='function'){
    try{
      const entries=await navigator.clipboard.read();
      for(const item of entries){
        const kind=item.types.find(t=>t==='application/pdf'||t.startsWith('image/'));
        if(!kind)continue;
        const blob=await item.getType(kind);
        const suffix=kind==='application/pdf'?'pdf':kind.split('/')[1];
        await loadDocument(new File([blob],'Pasted '+(kind==='application/pdf'?'document':'image')+'.'+suffix,{type:kind}));
        return;
      }
    }catch(e){log('Rich clipboard unavailable: '+errorText(e));}
  }
  if(typeof navigator.clipboard.readText==='function'){
    try{
      const text=await navigator.clipboard.readText();
      if(!text){status('Clipboard contains no printable text or image.');return;}
      priorSource=null;
      await activateSource({kind:'text',pages:1,text,name:'Pasted text'});
      return;
    }catch(e){log('Text clipboard unavailable: '+errorText(e));}
  }
  status('Bluefy blocked clipboard access. Choose Write text, then long-press in the editor and Paste.');
});
// Drag/drop extends the same locally processed intake pipeline on iPad or desktop.
// iPhone's file picker remains the primary import route.
const dropZone=document.querySelector('.picker');
for(const target of [dropZone,document.body]){
  target.addEventListener('dragover',event=>{
    if(event.dataTransfer && Array.from(event.dataTransfer.types||[]).includes('Files')){
      event.preventDefault();
      dropZone.classList.add('drag-hover');
    }
  });
  target.addEventListener('dragleave',()=>dropZone.classList.remove('drag-hover'));
  target.addEventListener('drop',async event=>{
    const file=event.dataTransfer?.files?.[0];
    dropZone.classList.remove('drag-hover');
    if(!file||busy)return;
    event.preventDefault();event.stopPropagation();
    await loadDocument(file);
  });
}
for(const id of ['text-font','text-size','text-weight']){
  $(id).addEventListener('change',()=>{updateTypefaceSelection();updatePreview();});
}
$('text-leading').addEventListener('input',()=>{updateTypefaceSelection();updatePreview();});
updateTypefaceSelection();

$('sample-pdf').addEventListener('click',()=>loadDocument(makeSamplePDF()));
$('photo-choose').addEventListener('click',()=>{$('photo-file').click();});
$('photo-file').addEventListener('change',async event=>{
  const file=event.target.files&&event.target.files[0];
  await loadDocument(file);
  event.target.value='';
});
for(const button of document.querySelectorAll('[data-photo-rotate]')){
  button.addEventListener('click',()=>setPhotoRotation(Number(button.dataset.photoRotate)));
}
$('photo-best').addEventListener('click',()=>{
  if(!source || source.kind!=='image')return;
  // Rotate a wide image: its long edge then runs down the roll and receives more dots.
  setPhotoRotation(source.image.naturalWidth>source.image.naturalHeight ? 90 : 0);
});
$('document-file').addEventListener('change',async event=>{
  const file=event.target.files&&event.target.files[0];
  await loadDocument(file);
  event.target.value='';
});
$('preview-page').addEventListener('change',()=>{if(source){$('preview-page').value=pageNumber();updatePreview();}});
for(const id of ['rotation','margin','method','density'])$(id).addEventListener('change',updatePreview);
$('compare-toggle').addEventListener('click',()=>{
  compareExpanded=!compareExpanded;
  $('comparison-grid').hidden=!compareExpanded;
  $('compare-toggle').textContent=compareExpanded?'Hide comparison':'Compare four methods';
  $('compare-toggle').setAttribute('aria-expanded',String(compareExpanded));
  if(compareExpanded)renderComparison(rawPreview,options());
});
$('compare-region').addEventListener('change',()=>renderComparison(rawPreview,options()));
for(const button of document.querySelectorAll('[data-method]')){
  button.addEventListener('click',()=>{
    $('method').value=button.dataset.method;
    updateComparisonSelection();
    updatePreview();
  });
}
for(const input of document.querySelectorAll('input[name="layout"]'))input.addEventListener('change',updatePreview);
$('contrast').addEventListener('input',()=>{$('contrast-value').textContent=$('contrast').value;updatePreview();});
$('connect').addEventListener('click',connectPrinter);
$('print-one').addEventListener('click',()=>printPages(pageNumber(),pageNumber()));
$('print-range').addEventListener('click',()=>{
  const first=Number($('page-from').value),last=Number($('page-to').value);
  if(!Number.isInteger(first)||!Number.isInteger(last)||first<1||last>source.pages||last<first){status('Please enter a valid page range.');return;}
  printPages(first,last);
});
$('cancel').addEventListener('click',()=>{abortRequested=true;status('Stopping transmission…');});
$('preview-zoom').addEventListener('click',()=>{
  const frame=document.querySelector('.paper-frame');
  const zoom=frame.classList.toggle('zoomed');
  $('preview-zoom').setAttribute('aria-pressed',String(zoom));
  $('preview-zoom').textContent=zoom?'Fit width':'Zoom 2×';
});
$('save-image').addEventListener('click',savePreview);
$('copy-log').addEventListener('click',async()=>{
  try{await navigator.clipboard.writeText($('log').textContent);status('Report copied.');}
  catch(e){status('Clipboard access denied: '+errorText(e));}
});
if('serviceWorker' in navigator&&location.protocol==='https:')navigator.serviceWorker.register('./sw.js').catch(e=>log('Offline cache unavailable: '+errorText(e)));
updateControls();
})();