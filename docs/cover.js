import {makeEpub} from './converter.js';
export function defaultCover(title){return {title,author:'',source:'auto',image:null,font:'serif',size:76,color:'#ffffff',position:'bottom',shade:30,showTitle:true,face:null};}
function wrap(ctx,txt,max){const lines=[];for(const paragraph of String(txt).split(/\n/)){let line='';for(const char of paragraph){if(line&&ctx.measureText(line+char).width>max){lines.push(line);line=char;}else line+=char;}lines.push(line);}return lines;}
export function drawCover(canvas,config,image=null){
 canvas.width=800;canvas.height=1200;const ctx=canvas.getContext('2d');ctx.fillStyle='#105e55';ctx.fillRect(0,0,800,1200);
 if(image){const scale=Math.max(800/image.width,1200/image.height),w=image.width*scale,h=image.height*scale;ctx.drawImage(image,(800-w)/2,(1200-h)/2,w,h);ctx.fillStyle='rgba(0,0,0,'+config.shade/100+')';ctx.fillRect(0,0,800,1200);}
 else{ctx.strokeStyle='#ffffff40';ctx.lineWidth=2;ctx.strokeRect(38,38,724,1124);ctx.fillStyle='#ffffff0c';ctx.beginPath();ctx.arc(400,310,240,0,Math.PI*2);ctx.fill();}
 if(!config.showTitle)return;
 const family=config.face?'"'+config.face+'"':config.font;let size=Number(config.size);let lines;let title=config.title||'Untitled';
 do{ctx.font='bold '+size+'px '+family;lines=wrap(ctx,title,680);if(lines.length*size*1.25<900)break;size-=4;}while(size>16);
 const lineHeight=size*1.25,authorSize=Math.round(size*.55),auth=config.author.trim(),height=lines.length*lineHeight+(auth?authorSize*1.6:0);
 let y=config.position==='top'?88:config.position==='middle'?(1200-height)/2:1200-88-height;
 ctx.textBaseline='top';ctx.textAlign='center';ctx.fillStyle=config.color;ctx.shadowColor='#0008';ctx.shadowBlur=8;ctx.shadowOffsetY=2;
 for(const line of lines){ctx.fillText(line,400,y,680);y+=lineHeight;}
 if(auth){ctx.font=authorSize+'px '+family;ctx.fillText(auth,400,y+authorSize*.3,680);}
}
export function canvasBytes(canvas){const b64=canvas.toDataURL('image/png').split(',')[1];return Uint8Array.from(atob(b64),c=>c.charCodeAt(0));}
export function applyCover(result,config,canvas){const cover=canvasBytes(canvas);const r=makeEpub({...result.book,title:config.title.trim()||result.title,author:config.author.trim(),cover});if(result.url)URL.revokeObjectURL(result.url);Object.assign(result,{title:config.title.trim()||result.title,blob:r.blob,coverBytes:cover,coverConfig:{...config},url:URL.createObjectURL(r.blob),coverPreview:canvas.toDataURL('image/png')});}
