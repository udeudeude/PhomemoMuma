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
{id:'georgia',label:'Georgia',family:'Georgia, serif',note:'Strong screen serif'}
]);
const sizes=Object.freeze([12,14,16,18,20]);
function family(id){return families.find(x=>x.id===id)||families[0]}
async function ready(){
  if(typeof document!=='undefined'&&document.fonts){
    await document.fonts.load('700 18px "Atkinson Hyperlegible Next"');
    await document.fonts.ready;
  }
}
function font(settings){
 const f=family(settings.font);
 const size=Math.min(36,Math.max(10,Number(settings.fontPx)||18));
 const weight=(String(settings.weight)==='400'?'400':'700');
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
 const lines=wrap(probe,text,WIDTH-margin*2);
 const height=Math.max(54,margin*2+lines.length*step+12);
 if(height>9000)throw Error('Text exceeds 9000 dots; split it into several documents.');
 const canvas=document.createElement('canvas');canvas.width=WIDTH;canvas.height=height;
 const ctx=canvas.getContext('2d',{willReadFrequently:true});
 ctx.fillStyle='#fff';ctx.fillRect(0,0,WIDTH,height);
 ctx.fillStyle='#000';ctx.font=f.css;ctx.textBaseline='top';
 lines.forEach((line,i)=>ctx.fillText(line,margin,margin+i*step));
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
 for(let i=0;i<sizes.length;i++){
  const size=sizes[i],y=42+i*39;
  ctx.font='700 13px Arial,sans-serif';ctx.fillText(size+' dot',10,y+3);
  ctx.font='700 '+size+'px '+face.family;
  ctx.fillText('Il1 0O B8 rn m 5S',74,y);
 }
 return canvas;
}
function calibrationSheet(settings={}){
 const separator=12;
 const sheet=document.createElement('canvas');
 sheet.width=WIDTH;sheet.height=families.length*(245+separator)+18;
 const ctx=sheet.getContext('2d',{willReadFrequently:true});
 ctx.fillStyle='#fff';ctx.fillRect(0,0,sheet.width,sheet.height);
 families.forEach((f,i)=>{
  const y=8+i*(245+separator);
  ctx.drawImage(specimen(f.id,settings),0,y);
  ctx.fillStyle='#000';ctx.fillRect(10,y+249,WIDTH-20,1);
 });
 return sheet;
}
root.MumaType=Object.freeze({families,sizes,font,wrap,textCanvas,specimen,calibrationSheet,ready,physicalMm});
})(typeof window!=='undefined'?window:{});
