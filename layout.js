/* PhomemoMuma PDF layout intelligence.
 * Conservative: preserve geometry unless the PDF contains abundant selectable
 * text, in a single column, that would otherwise become microscopically small.
 * No remote service, document upload, or machine learning.
 */
(function(root) {
'use strict';
const finite=(x,fallback=0)=>Number.isFinite(Number(x))?Number(x):fallback;
const median=(arr)=>{if(!arr.length)return 0;const x=arr.slice().sort((a,b)=>a-b);return x[Math.floor(x.length/2)];};
function records(content){
 const items=Array.isArray(content)?content:Array.isArray(content?.items)?content.items:[];
 return items.filter(item=>item && typeof item.str==='string' && item.str.trim()).map(item=>{
  const transform=item.transform||[];
  const fontHeight=Math.max(1,Math.abs(finite(item.height,0))||Math.hypot(finite(transform[2],0),finite(transform[3],0))||12);
  return {str:item.str,x:finite(transform[4],0),y:finite(transform[5],0),
          width:Math.abs(finite(item.width,0))||item.str.length*fontHeight*.5,
          height:fontHeight, hasEOL:!!item.hasEOL};
 });
}
function linesFor(items){
 if(!items.length)return [];
 const size=median(items.map(x=>x.height));
 const tolerance=Math.min(5,Math.max(1.5,size*.35));
 // PDF text coordinates increase upward. Group similar baselines first, then sort left to right.
 const sorted=items.slice().sort((a,b)=>b.y-a.y||a.x-b.x);
 const lines=[];
 for(const item of sorted){
  const line=lines.length ? lines[lines.length-1] : null;
  if(line && Math.abs(line.y-item.y)<=tolerance){
   line.items.push(item);
   line.y=(line.y*(line.items.length-1)+item.y)/line.items.length;
  }else lines.push({y:item.y,items:[item]});
 }
 for(const line of lines)line.items.sort((a,b)=>a.x-b.x);
 return lines;
}
function lineString(items){
 let result='',prev=null;
 for(const item of items){
  const current=item.str.replace(/\s+/g,' ').trim();
  if(!current)continue;
  if(prev) {
   const gap=item.x-(prev.x+prev.width);
   const noLeadingSpace=/^[,.:;!?%)\]}]/.test(current);
   const previousEndsSpace=/\s$/.test(prev.str);
   const currentBeginsSpace=/^\s/.test(item.str);
   if(!noLeadingSpace && (previousEndsSpace || currentBeginsSpace || gap>Math.max(1.0,Math.min(prev.height,item.height)*.18)))result+=' ';
  }
  result+=current;prev=item;
 }
 return result.trim();
}
function extract(content){
 const rows=linesFor(records(content));
 let output='',lastY=null,lastSize=12;
 for(const row of rows){
  const str=lineString(row.items);
  if(!str)continue;
  if(output){
   const gap=lastY-row.y;
   output+=gap>lastSize*1.7?'\n\n':' ';
  }
  output+=str;
  lastY=row.y;lastSize=median(row.items.map(i=>i.height))||12;
 }
 return output.trim();
}
function analyze(content,pageWidth,printableWidth=360) {
 const pieces=records(content);
 const lines=linesFor(pieces);
 const chars=pieces.reduce((n,x)=>n+x.str.trim().length,0);
 const medianHeight=median(pieces.map(x=>x.height));
 const page=Math.max(1,finite(pageWidth,612));
 const scaled=medianHeight * Math.max(1,finite(printableWidth,360))/page;
 // Repeated unusually large gaps across the same baseline indicate likely
 // parallel text columns or a tabular grid, whose semantics reflow may destroy.
 const manyGaps=lines.filter(row=>{
  const words=row.items;
  for(let i=1;i<words.length;i++){
   const prev=words[i-1],next=words[i],gap=next.x-(prev.x+prev.width);
   if(gap>page*.12 && prev.x<page*.52 && next.x>page*.48)return true;
  }
  return false;
 }).length;
 const complex=manyGaps>=Math.max(2,Math.floor(lines.length*.2));
 const textHeavy=chars>=110 && lines.length>=7;
 // A conservative threshold: an 18-dot typeface will generally have fewer than
 // 18 dots of x-height. Only automate reflow for clearly small dense prose.
 const needsReflow=textHeavy && scaled<14.5 && !complex;
 const mode=needsReflow?'reflow':'crop';
 let reason;
 if(needsReflow)reason='Dense selectable text is too small at this width. Text will be rewrapped for readability.';
 else if(complex)reason='Likely multiple columns or a table; keeping page geometry avoids rearranging content.';
 else if(!textHeavy)reason='Little selectable prose detected; trimming blank margins preserves drawings and layout.';
 else reason='Text appears large enough to keep its layout after trimming blank margins.';
 return {mode,reason,estimatedDotHeight:Math.round(scaled*10)/10,chars,lineCount:lines.length,possibleColumns:complex,textHeavy,hasText:chars>0};
}

function inspectGraphics(functionCodes,ops) {
 if(!Array.isArray(functionCodes) || !ops)return {hasImages:false,complexVectors:false,inspected:false};
 const imageNames=[
  'paintImageMaskXObject','paintImageMaskXObjectGroup','paintImageXObject',
  'paintInlineImageXObject','paintInlineImageXObjectGroup','paintImageXObjectRepeat',
  'paintImageMaskXObjectRepeat','paintSolidColorImageMask'
 ];
 const imageCodes=new Set(imageNames.map(name=>ops[name]).filter(v=>typeof v==='number'));
 const images=functionCodes.filter(code=>imageCodes.has(code)).length;
 const vectors=typeof ops.constructPath==='number'
   ? functionCodes.filter(code=>code===ops.constructPath).length : 0;
 return {hasImages:images>0,complexVectors:vectors>=3,images,vectorPaths:vectors,inspected:true};
}
const api=Object.freeze({analyze,extract,records,linesFor,inspectGraphics});
if(typeof module!=='undefined' && module.exports)module.exports=api;
else root.MumaLayout=api;
})(typeof window!=='undefined'?window:{});
