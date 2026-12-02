/* PhomemoMuma type layout and font calibration.
 * Raster sizes are actual 203-dpi printer dots, not CSS display pixels.
 * The printer's physical output, not the on-screen chart, decides minimum legibility.
 */
(function(root){
'use strict';
const WIDTH=384;
const families=Object.freeze([
{id:'atkinson',label:'Atkinson Hyperlegible Next',family:'"Atkinson Hyperlegible Next", Arial, sans-serif', note:'Distinct 1/I/l and 0/O'},
{id:'verdana',label:'Verdana',family:'Verdana, Geneva, sans-serif',note:'Wide counters and large x-height'},
{id:'arial',label:'Arial',family:'Arial, Helvetica, sans-serif',note:'Compact standard sans'},
{id:'menlo',label:'Menlo',family:'Menlo, Monaco, monospace',note:'Monospaced codes and numbers'},
{id:'georgia',label:'Georgia',family:'Georgia, serif',note:'Strong screen serif'},
{id:'spleen',label:'Spleen 6×12 (bitmap)',family:'monospace',note:'Unantialiased 6-by-12-dot glyphs; experimental'}
]);
const sizes=Object.freeze([12,14,16,18,20]);
function family(id){return families.find(x=>x.id===id)||families[0]}
let spleenGlyphs=null, spleenLoad=null;
function parseSpleen(data){
 const glyphs=new Map();let current=null,inBitmap=false;
 for(const line of data.split(/\r?\n/)){
  if(line.startsWith('STARTCHAR ')){current={code:-1,width:6,height:12,xoff:0,yoff:-3,advance:6,rows:[]};inBitmap=false;}
  else if(line==='ENDCHAR'){
    if(current&&current.code>=0)glyphs.set(current.code,current);
    current=null;inBitmap=false;
  }else if(current){
    if(line.startsWith('ENCODING '))current.code=Number(line.split(/\s+/)[1]);
    else if(line.startsWith('DWIDTH '))current.advance=Number(line.split(/\s+/)[1]);
    else if(line.startsWith('BBX ')){
      const p=line.split(/\s+/).slice(1).map(Number);
      [current.width,current.height,current.xoff,current.yoff]=p;
    }else if(line==='BITMAP')inBitmap=true;
    else if(inBitmap&&/^[0-9a-fA-F]+$/.test(line))current.rows.push(parseInt(line,16));
  }
 }
 if(!glyphs.has(65)||!glyphs.has(32))throw Error('Bitmap font missing ASCII glyphs');
 return glyphs;
}
async function loadSpleen(){
 if(spleenGlyphs)return spleenGlyphs;
 if(!spleenLoad)spleenLoad=fetch('./fonts/spleen-6x12.bdf').then(async r=>{
  if(!r.ok)throw Error('Spleen font not available: '+r.status);
  return parseSpleen(await r.text());
 }).then(result=>(spleenGlyphs=result));
 return spleenLoad;
}
function drawSpleen(ctx,text,x,y){
 if(!spleenGlyphs)throw Error('Spleen 6×12 font not yet loaded');
 let pen=x;
 const fallback=spleenGlyphs.get(63);
 for(const character of text){
  const glyph=spleenGlyphs.get(character.codePointAt(0))||fallback;
  if(glyph){
   const top=y+9-glyph.height-glyph.yoff;
   const bits=Math.ceil(glyph.width/8)*8;
   for(let row=0;row<glyph.rows.length;row++)
    for(let col=0;col<glyph.width;col++)
     if((glyph.rows[row]>>>(bits-col-1))&1)ctx.fillRect(pen+glyph.xoff+col,top+row,1,1);
   pen+=glyph.advance;
  }else pen+=6;
 }
}
async function ready(){
  if(typeof document!=='undefined'&&document.fonts){
    await document.fonts.load('700 18px "Atkinson Hyperlegible Next"');
    await document.fonts.ready;
  }
  // A missing optional bitmap font must not prevent ordinary document rendering.
  try{await loadSpleen()}catch(e){if(typeof console!=='undefined')console.warn('Spleen 6x12 unavailable:',e.message)}
}
function font(settings){
 const f=family(settings.font);
 const size=f.id==='spleen'?12:Math.min(36,Math.max(10,Number(settings.fontPx)||18));
 const weight=f.id==='spleen'?'400':(String(settings.weight)==='400'?'400':'700');
 return {size,weight,family:f.family,label:f.label,css:weight+' '+size+'px '+f.family};
}
function physicalMm(dots){return dots*25.4/203}
function wrap(ctx,text,maxWidth){
 const lines=[];
 for(const paragraph of String(text||'').replace(/\r/g,'').split('\n')){
   if(!paragraph.trim()){lines.push('');continue}
   let line='';
   for(const word of paragraph.trim().split(/\s+/)){
     const candidate=line?line+' '+word:word;
     if(ctx.measureText(candidate).width<=maxWidth){line=candidate;continue}
     if(line){lines.push(line);line=''}
     // Split long unbreakable tokens by glyph, never clip or discard them.
     for(const glyph of word){
       if(line&&ctx.measureText(line+glyph).width>maxWidth){lines.push(line);line=glyph}
       else line+=glyph;
     }
   }
   lines.push(line);
 }
 return lines;
}
function textCanvas(text,settings={}){
 const margin=Math.min(48,Math.max(2,Number(settings.margin)||12));
 const f=font(settings);
 const step=Math.max(f.size+2,Math.ceil(f.size*Number(settings.leading||1.38)));
 const probe=document.createElement('canvas').getContext('2d');
 probe.font=f.css;
 if(settings.font==='spleen')probe.measureText=s=>({width:[...s].length*6});
 const lines=wrap(probe,text,WIDTH-margin*2);
 const height=Math.max(54,margin*2+lines.length*step+12);
 if(height>9000)throw Error('Text exceeds 9000 dots; split it into several documents.');
 const canvas=document.createElement('canvas');canvas.width=WIDTH;canvas.height=height;
 const ctx=canvas.getContext('2d',{willReadFrequently:true});
 ctx.fillStyle='#fff';ctx.fillRect(0,0,WIDTH,height);
 ctx.fillStyle='#000';ctx.font=f.css;ctx.textBaseline='top';
 lines.forEach((line,i)=>f.size===12&&settings.font==='spleen'?drawSpleen(ctx,line,margin,margin+i*step):ctx.fillText(line,margin,margin+i*step));
 return canvas;
}
function specimen(fontId, settings={}){
 const w=WIDTH,h=245;
 const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
 const ctx=canvas.getContext('2d',{willReadFrequently:true});
 ctx.fillStyle='#fff';ctx.fillRect(0,0,w,h);ctx.fillStyle='#000';ctx.textBaseline='top';
 const face=family(fontId);ctx.font='700 16px Arial,sans-serif';
 ctx.fillText(face.label,10,8);
 ctx.fillRect(10,32,w-20,1);
 if(fontId==='spleen'){
  const examples=['Il1 0O B8 rn m 5S','Aa Bb Cc Dd Qq Gg','0123456789 $ & / :','The quick brown fox','smallest exact pixels'];
  examples.forEach((line,i)=>{
    ctx.font='700 13px Arial,sans-serif';
    ctx.fillText('12 dot',10,44+i*36);
    drawSpleen(ctx,line,74,49+i*36);
  });
 }else{
  for(let i=0;i<sizes.length;i++){
   const size=sizes[i],y=42+i*39;
   ctx.font='700 13px Arial,sans-serif';ctx.fillText(size+' dot',10,y+3);
   ctx.font='700 '+size+'px '+face.family;
   ctx.fillText('Il1 0O B8 rn m 5S',74,y);
  }
 }
 return canvas;
}
function calibrationSheet(settings={}){
 // A single short physical calibration chart: four sizes per outline font
 // and native 12-dot bitmap type. About 104 mm of paper at 203 dpi.
 const regularHeight=145,bitmapHeight=102;
 const sheet=document.createElement('canvas');
 sheet.width=WIDTH;sheet.height=(families.length-1)*regularHeight+bitmapHeight+12;
 const ctx=sheet.getContext('2d',{willReadFrequently:true});
 ctx.fillStyle='#fff';ctx.fillRect(0,0,sheet.width,sheet.height);
 ctx.fillStyle='#000';ctx.textBaseline='top';
 let y=8;
 for(const face of families){
   ctx.font='700 14px Arial,sans-serif';ctx.fillText(face.label,10,y);
   ctx.fillRect(10,y+22,WIDTH-20,1);
   if(face.id==='spleen'){
     ctx.font='700 12px Arial,sans-serif';ctx.fillText('12',10,y+34);
     drawSpleen(ctx,'Il1 O0 B8 rn m 5S',46,y+35);
     drawSpleen(ctx,'The quick brown fox',46,y+59);
     ctx.fillRect(10,y+bitmapHeight-4,WIDTH-20,1);y+=bitmapHeight;
   }else{
     const values=[12,14,16,18],starts=[30,53,77,102];
     for(let i=0;i<values.length;i++){
       ctx.font='700 12px Arial,sans-serif';ctx.fillText(String(values[i]),10,y+starts[i]+2);
       ctx.font='700 '+values[i]+'px '+face.family;
       ctx.fillText('Il1 0O B8 rn m 5S',46,y+starts[i]);
     }
     ctx.fillRect(10,y+regularHeight-4,WIDTH-20,1);y+=regularHeight;
   }
 }
 return sheet;
}
root.MumaType=Object.freeze({families,sizes,font,wrap,textCanvas,specimen,calibrationSheet,ready,physicalMm,parseSpleen,drawSpleen});
})(typeof window!=='undefined'?window:{});
