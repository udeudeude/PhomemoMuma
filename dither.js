/* PhomemoMuma monochrome image algorithms.
 * Pure, dependency-free processing; each preview and print uses the same method.
 * Source pixels are RGBA and output is RGBA with only 0/255 channel values.
 */
(function(root){
  'use strict';
  const methods = Object.freeze([
    {id:'sharp', name:'Crisp black & white', note:'Documents and line art'},
    {id:'floyd', name:'Floyd–Steinberg', note:'Smooth photographs'},
    {id:'atkinson', name:'Atkinson', note:'Clear, open midtones'},
    {id:'bayer', name:'Ordered 4×4', note:'Regular halftone texture'}
  ]);
  const matrix = [0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5];
  function apply(rgba,w,h,method='sharp',contrast=0) {
    if(!Number.isInteger(w)||!Number.isInteger(h)||w<1||h<1||rgba.length!==w*h*4) throw Error('Invalid image dimensions');
    if(!methods.some(m=>m.id===method)) throw Error('Unknown dithering method: '+method);
    const luma = new Float32Array(w*h);
    const output = new Uint8ClampedArray(rgba.length);
    const gain = Math.max(.3, Math.min(1.7,1 + Number(contrast)/100));
    for(let i=0;i<w*h;i++){
      const at=i*4,opacity=rgba[at+3]/255;
      const lum=(rgba[at]*.299+rgba[at+1]*.587+rgba[at+2]*.114)*opacity+255*(1-opacity);
      luma[i]=Math.max(0,Math.min(255,(lum-128)*gain+128));
    }
    function distribute(x,y,error,amount){
      if(x>=0&&x<w&&y>=0&&y<h) luma[y*w+x]+=error*amount;
    }
    for(let y=0;y<h;y++){
      const rightToLeft = method==='floyd' && (y%2===1);
      for(let step=0;step<w;step++){
        const x=rightToLeft ? w-1-step : step;
        const i=y*w+x, old=luma[i];
        let value;
        if(method==='bayer'){
          // Thresholds 8..248; exact white and black stay unchanged.
          value=old > (matrix[(y%4)*4+(x%4)]+.5)*16 ? 255 : 0;
        } else {
          value=old < (method==='sharp' ? 180 : 128) ? 0 : 255;
        }
        if(method==='floyd'){
          const error=old-value,sign=rightToLeft ? -1 : 1;
          distribute(x+sign,y,error,7/16);
          distribute(x-sign,y+1,error,3/16);
          distribute(x,y+1,error,5/16);
          distribute(x+sign,y+1,error,1/16);
        } else if(method==='atkinson'){
          const error=(old-value)/8;
          distribute(x+1,y,error,1);
          distribute(x+2,y,error,1);
          distribute(x-1,y+1,error,1);
          distribute(x,y+1,error,1);
          distribute(x+1,y+1,error,1);
          distribute(x,y+2,error,1);
        }
        const at=i*4;
        output[at]=output[at+1]=output[at+2]=value;
        output[at+3]=255;
      }
    }
    return output;
  }
  const api=Object.freeze({methods,apply});
  if(typeof module!=='undefined'&&module.exports) module.exports=api;
  else root.MumaDither=api;
})(typeof window!=='undefined'?window:{});
