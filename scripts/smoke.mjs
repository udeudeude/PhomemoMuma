// No-browser-package integration smoke test for the browser interface.
// Runs full document app with lightweight mock canvas, clipboard and PDF renderer.
// This catches errors that static string checks cannot, including activation bugs.
import fs from 'node:fs';
import assert from 'node:assert/strict';

const read=p=>fs.readFileSync(p,'utf8');
const elements=new Map();
function mkCanvas(id=''){
  const c=baseElement(id);
  c.width=384;c.height=140;
  const ctx={
    fillRect(){},fillText(){},drawImage(){},translate(){},rotate(){},
    measureText:s=>({width:String(s).length*7}),
    getImageData(_x,_y,w,h){
      const data=new Uint8ClampedArray(w*h*4);
      for(let i=0;i<data.length;i+=4){data[i]=data[i+1]=data[i+2]=data[i+3]=255;}
      return {data,width:w,height:h};
    },
    createImageData(w,h){return {data:new Uint8ClampedArray(w*h*4),width:w,height:h};},
    putImageData(){},clearRect(){},save(){},restore(){}
  };
  c.getContext=()=>ctx;
  c.toDataURL=()=> 'data:image/png;base64,AA==';
  return c;
}
function baseElement(id){
  const handlers={};
  const classes=new Set();
  return {
    id,value:'',checked:false,disabled:false,hidden:false,
    textContent:'',files:[],style:{},dataset:{},attributes:{},handlers,
    classList:{
      add:x=>classes.add(x),remove:x=>classes.delete(x),
      toggle:x=>classes.has(x)?(classes.delete(x),false):(classes.add(x),true),
      contains:x=>classes.has(x)
    },
    setAttribute(k,v){this.attributes[k]=v;},
    addEventListener(name,fn){(handlers[name]||(handlers[name]=[])).push(fn);},
    async fire(name,payload={}){for(const fn of handlers[name]||[])await fn({target:this,preventDefault(){},stopPropagation(){},...payload});},
    click(){return this.fire('click');},focus(){}
  };
}
const options={ 'text-font':'atkinson','text-size':'18','text-weight':'700','text-leading':'1.35',
  'density':'4','method':'sharp','margin':'12','contrast':'0','rotation':'0','compare-region':'middle',
  'preview-page':'1','page-from':'1','page-to':'1'
};
function node(id){
  if(!elements.has(id)){
    const e=id==='preview'||id.startsWith('compare-')||id.startsWith('type-')?mkCanvas(id):baseElement(id);
    if(id in options)e.value=options[id];
    elements.set(id,e);
  }
  return elements.get(id);
}
const rotations=[0,90,180,270].map(degrees=>{const e=baseElement('rotate-'+degrees);e.dataset.photoRotate=String(degrees);return e;});
const methods=['sharp','floyd','atkinson','bayer'].map(method=>{const e=baseElement(method);e.dataset.method=method;return e;});
const faces=['atkinson','verdana','arial','menlo','georgia','spleen'].map(font=>{const e=baseElement(font);e.dataset.typeface=font;return e;});
const radio=Object.fromEntries(['auto','fit','crop','reflow'].map(value=>[value,Object.assign(baseElement('radio-'+value),{value,checked:value==='fit'})]));
const document={
  body:baseElement('body'),head:{appendChild(){}},
  fonts:{load:async()=>[],ready:Promise.resolve()},
  getElementById:node,
  createElement:tag=>tag==='canvas'?mkCanvas():baseElement(tag),
  querySelector(selector){
    if(selector==='input[name="layout"]:checked')return Object.values(radio).find(e=>e.checked);
    const match=selector.match(/^input\[name="layout"\]\[value="(\w+)"\]$/);
    if(match)return radio[match[1]];
    if(selector==='.picker')return node('picker');
    if(selector==='.paper-frame')return node('paper-frame');
    throw Error('Unexpected querySelector '+selector);
  },
  querySelectorAll(selector){
    if(selector==='[data-photo-rotate]')return rotations;
    if(selector==='[data-method]')return methods;
    if(selector==='[data-typeface]')return faces;
    if(selector==='input[name="layout"]')return Object.values(radio);
    throw Error('Unexpected querySelectorAll '+selector);
  }
};
// Keep HTML-radio exclusivity in the mock as a real browser would.
for(const item of Object.values(radio))Object.defineProperty(item,'checked',{
  get(){return this._checked||false;},
  set(v){if(v)for(const other of Object.values(radio))other._checked=false;this._checked=!!v;}
});
radio.fit.checked=true;
class FakeFile {
  constructor(parts,name,info={}){this.name=name;this.type=info.type||'';this.parts=parts;}
  async arrayBuffer(){return new ArrayBuffer(64);}
  async text(){return this.parts.map(x=>String(x)).join('');}
}
class FakeImage {
  constructor(){this.naturalWidth=1200;this.naturalHeight=800;}
  set src(x){this._src=x; if(this.onload)this.onload();}
  get src(){return this._src;}
}
const win={};
new Function('window',read('dither.js'))(win);
new Function('window',read('layout.js'))(win);
new Function('window','document','fetch',read('type.js'))(win,document,async()=>({ok:true,text:async()=>read('fonts/spleen-6x12.bdf')}));
const sampleItems=Array.from({length:12},(_,i)=>({
  str:'A comfortably long sentence that needs to be reflowed for narrow thermal paper.',
  transform:[11,0,0,11,52,710-i*17],height:11,width:390
}));
let pdfGraphics=[];
const pdfPage={
  rotate:0,
  getTextContent:async()=>({items:sampleItems}),
  getOperatorList:async()=>({fnArray:pdfGraphics}),
  getViewport:({scale=1,rotation=0})=>({width:612*scale,height:792*scale,rotation}),
  render:()=>({promise:Promise.resolve()})
};
win.pdfjsLib={
  GlobalWorkerOptions:{},
  OPS:{paintImageXObject:85,constructPath:91},
  getDocument:()=>({promise:Promise.resolve({numPages:2,getPage:async()=>pdfPage})})
};
const nav={clipboard:{
  read:async()=>{throw Error('rich clipboard disallowed');},
  readText:async()=> 'This plain text was copied from another app.'
}};
const globals={
 document,window:win,navigator:nav,File:FakeFile,Image:FakeImage,
 URL:{createObjectURL:()=> 'blob:mock',revokeObjectURL(){}},
 location:{protocol:'http:'},confirm:()=>true,
 setTimeout,clearTimeout,console
};
new Function(...Object.keys(globals),read('documents.js'))(...Object.values(globals));

await node('write-content').fire('click');
assert.equal(node('filename').textContent,'Untitled text');
assert.equal(node('type-tools').hidden,false);
assert.equal(node('editable-text').hidden,false);
console.log('PASS direct text activation');

node('editable-text').value='A paragraph in the direct text editor';
await node('editable-text').fire('input');
assert.ok(node('dimensions').textContent.includes('384'));
console.log('PASS text editing produces a print preview');

await node('paste-content').fire('click');
assert.equal(node('filename').textContent,'Pasted text');
assert.equal(node('editable-text').value,'This plain text was copied from another app.');
console.log('PASS clipboard fallback from rejected rich read to text');

await node('sample-pdf').fire('click');
assert.equal(node('filename').textContent,'PhomemoMuma-sample.pdf');
assert.equal(document.querySelector('input[name="layout"]:checked').value,'auto');
assert.equal(node('layout-advice').hidden,false);
assert.ok(node('layout-advice').textContent.includes('Automatic: readable text'));
assert.equal(node('type-tools').hidden,false);
console.log('PASS PDF import and automatic reflow with recommendation');

radio.crop.checked=true;
await radio.crop.fire('change');
assert.ok(node('layout-advice').textContent.includes('Selected: trimmed original page'));
assert.equal(node('type-tools').hidden,true);
console.log('PASS manual PDF override preserves page geometry');

pdfGraphics=[85];
await node('sample-pdf').fire('click');
assert.equal(document.querySelector('input[name="layout"]:checked').value,'auto');
assert.ok(node('layout-advice').textContent.includes('Automatic: trimmed original page'));
assert.ok(node('layout-advice').textContent.includes('illustrations'));
console.log('PASS automatic PDF retains embedded imagery instead of silently discarding it');
pdfGraphics=[];

await node('font-chart').fire('click');
assert.ok(node('filename').textContent.includes('Small-font'));
await node('font-back').fire('click');
assert.equal(node('filename').textContent,'PhomemoMuma-sample.pdf');
console.log('PASS font calibration and restore original source');

const imageFile=new FakeFile(['image'],'test.png',{type:'image/png'});
await node('document-file').fire('change',{target:{files:[imageFile],value:'test.png'}});
assert.equal(node('filename').textContent,'test.png');
assert.equal(node('photo-orientation').hidden,false);
assert.equal(node('method').value,'floyd');
console.log('PASS image import and photographic default');

const dropped=new FakeFile(['note'],'drop.txt',{type:'text/plain'});
await node('picker').fire('drop',{dataTransfer:{files:[dropped]}});
assert.equal(node('filename').textContent,'drop.txt');
console.log('PASS file drop through same importer');
console.log('All browser interface smoke checks passed.');
