// WeRead Bridge — local-only EPUB 2.0 conversion core. MIT.
const te = new TextEncoder();
const encoders = new Map();
const decodeBytes = (bytes, label='windows-1252') => {
  if (!encoders.has(label)) encoders.set(label, new TextDecoder(label));
  return encoders.get(label).decode(bytes);
};
export const esc = value => String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
const fail = message => {throw new Error(message);};
const charsetMap = {0:'windows-1252',1:'windows-1252',128:'shift_jis',129:'euc-kr',134:'gbk',136:'big5',161:'windows-1253',162:'windows-1254',177:'windows-1255',178:'windows-1256',186:'windows-1257',204:'windows-1251',222:'windows-874',238:'windows-1250'};
const codePageMap = {936:'gbk',950:'big5',932:'shift_jis',949:'euc-kr',1250:'windows-1250',1251:'windows-1251',1252:'windows-1252',1253:'windows-1253',1254:'windows-1254',1255:'windows-1255',1256:'windows-1256',1257:'windows-1257',65001:'utf-8'};
const skipDest=new Set(['fonttbl','colortbl','stylesheet','info','filetbl','listtable','listoverridetable','rsidtbl','revtbl','xmlnstbl','latentstyles','themedata','colorschememapping','datastore','generator','header','headerl','headerr','headerf','footer','footerl','footerr','footerf','footnote','annotation','atnauthor','atnid','object','objdata','shpinst','shprslt','shp','shpgrp','shppict','nonshppict','pict','fldinst','private','docvar','mmathPr','listtext','pntext','pn','aftnsep','aftnsepc','ftnsep','ftnsepc','background','datafield','formfield','listpicture','nonesttables','xmlopen','xmlclose']);
function groupEnd(s,start){
  let depth=0; const r=/\\(?:[{}\\]|bin-?\d+ ?)|[{}]/g;r.lastIndex=start;let m;
  while((m=r.exec(s))){const token=m[0];if(token==='{')depth++;else if(token==='}'){if(--depth===0)return r.lastIndex;}else if(token.startsWith('\\bin')){const n=Number(token.substring(4).trim());if(n<0||!Number.isSafeInteger(n))fail('RTF 二进制图片结构无效');r.lastIndex+=n;}}
  fail('RTF 括号结构不完整 / Unbalanced RTF group');
}
function controlFields(h){const get=k=>h.match(new RegExp('\\\\'+k+'(-?\\d+)\\b'))?.[1]??null;
  return {fmt:h.match(/\\(jpegblip|pngblip|wmetafile|emfblip|dibitmap|wbitmap|macpict)(?:-?\d+)?\b/)?.[1],uid:h.match(/\{\\\*\s*\\blipuid\s+([0-9a-f]{32})\s*\}/i)?.[1]?.toLowerCase(),tag:get('bliptag'),geom:['picw','pich','picwgoal','pichgoal','picscalex','picscaley'].map(get)};
}
function payload(s,p){
  let i=p.start+6; // {\\pict
  while(i<p.end-1){const c=s[i];if(/\s/.test(c)){i++;continue;}
    if(c==='{'){i=groupEnd(s,i);continue;}
    if(c==='\\'){let m=/^\\([a-z]+)(-?\d+)? ?/i.exec(s.slice(i,i+100));if(!m)fail('不支持的 RTF 图片控制字符');if(m[1].toLowerCase()==='bin')fail('此版本尚不支持二进制 RTF 图片');i+=m[0].length;continue;}
    break;
  }
  let hex=s.slice(i,p.end-1).replace(/\s/g,'');if(!hex||hex.length%2||!/^[0-9a-f]+$/i.test(hex))fail('图片数据损坏，已暂停转换');
  const bytes=new Uint8Array(hex.length/2);for(let j=0;j<bytes.length;j++)bytes[j]=parseInt(hex.slice(j*2,j*2+2),16);
  return bytes;
}
// Follow the JPEG markers, not a byte search: EXIF/APP segments can contain their own
// JPEG thumbnails. The first actual EOI after the image scans is the image boundary.
export function jpegBounds(bytes){
  const invalid=()=>fail('JPEG 图片不完整');
  if(bytes.length<4||bytes[0]!==255||bytes[1]!==216)invalid();
  let i=2,width=0,height=0,inScan=false,sawScan=false;
  while(i<bytes.length){
    let marker;
    if(inScan){
      const next=bytes.indexOf(255,i);if(next<0)invalid();i=next+1;
      while(i<bytes.length&&bytes[i]===255)i++;
      if(i>=bytes.length)invalid();marker=bytes[i++];
      if(marker===0||marker>=208&&marker<=215)continue;
      inScan=false;
    }else{
      if(bytes[i++]!==255)invalid();
      while(i<bytes.length&&bytes[i]===255)i++;
      if(i>=bytes.length)invalid();marker=bytes[i++];
    }
    if(marker===217){if(!sawScan||!width||!height)invalid();return [width,height,i];}
    if(marker===0||marker===216||marker>=208&&marker<=215)invalid();
    if(marker===1)continue;
    if(i+2>bytes.length)invalid();const len=bytes[i]*256+bytes[i+1];
    if(len<2||i+len>bytes.length)invalid();
    if([192,193,194,195,197,198,199,201,202,203,205,206,207].includes(marker)){
      if(len<8)invalid();height=bytes[i+3]*256+bytes[i+4];width=bytes[i+5]*256+bytes[i+6];
    }
    if(marker===218){if(len<6||!width||!height)invalid();sawScan=true;inScan=true;}
    i+=len;
  }
  invalid();
}
function pictureSize(bytes,fmt){
  if(fmt==='pngblip'){if(bytes.length<24||bytes[0]!==137||bytes[1]!==80||bytes[2]!==78||bytes[3]!==71||bytes[4]!==13||bytes[5]!==10||bytes[6]!==26||bytes[7]!==10)fail('PNG 文件头损坏');const d=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);return [d.getUint32(16),d.getUint32(20)];}
  if(fmt==='jpegblip')return jpegBounds(bytes);
  fail('仅支持 JPEG/PNG 原始图片；其他图片格式暂时暂停转换。');
}
function identifyPictures(s){
  const r=/\{\\pict\b/g;let m;const raw=[];
  while((m=r.exec(s))){const start=m.index,end=groupEnd(s,start),meta=controlFields(s.slice(start,Math.min(end,start+2048)));raw.push({start,end,...meta});r.lastIndex=end;}
  const logical=[];let fallback=0;
  for(let i=0;i<raw.length;i++){
    const a=raw[i],b=raw[i+1];let start=a.start,end=a.end,floating=false;
    const same=b&&a.uid&&a.uid===b.uid&&a.tag!==null&&a.tag===b.tag&&a.geom.slice(0,4).every(x=>x!==null)&&a.geom.every((x,j)=>x===b.geom[j]);
    if(same&&['jpegblip','pngblip'].includes(a.fmt)&&['wmetafile','emfblip'].includes(b.fmt)&&b.start-a.end<8192){
      const before=s.slice(Math.max(0,a.start-8192),a.start),between=s.slice(a.end,b.start);
      const prop=/\\sn\s+pib\s*\}\s*\{\\sv\s*$/.test(before);const result=/\{\\shprslt\b/.test(between);
      const shape=[...before.matchAll(/\{\\shp\b/g)].at(-1);
      if(prop&&result&&shape&&!/\\(?:shptxt|txbxText|shpgrp|object|bin)\b/.test(before.slice(shape.index)+between)){
        const ss=Math.max(0,a.start-8192)+shape.index,se=groupEnd(s,ss);
        if(se>=b.end&&/^\s*\\par\s*\}\s*\}$/.test(s.slice(b.end,se))){start=ss;end=se;floating=true;i++;fallback++;}
      }
    }
    if(!['jpegblip','pngblip'].includes(a.fmt))fail('检测到未支持的 WMF/EMF 或其他图片，未自动丢弃。请保留原文件。');
    const rawBytes=payload(s,a),[width,height,imageEnd]=pictureSize(rawBytes,a.fmt);const bytes=imageEnd&&imageEnd<rawBytes.length?rawBytes.slice(0,imageEnd):rawBytes;if(!width||!height||width*height>160_000_000)fail('图片尺寸异常或过大，已暂停');
    logical.push({start,end,bytes,width,height,ext:a.fmt==='jpegblip'?'jpg':'png',floating,anchor:a.start,number:logical.length+1});
  }
  return {logical,raw:raw.length,fallback};
}
function readFonts(s){const out=new Map();let p=s.indexOf('{\\fonttbl');if(p>=0){const end=groupEnd(s,p);for(const m of s.slice(p,end).matchAll(/\{\\f(\d+)\b[^{}]*?\\fcharset(\d+)\b/g))out.set(Number(m[1]),charsetMap[Number(m[2])]);}return out;}
function parseRTF(s,bytes,pictures,defaultCodepage){
  const fonts=readFonts(s);const defaultFont=Number(s.match(/\\deff(\d+)\b/)?.[1]??0);
  let i=0,st={skip:false,uc:1,font:defaultFont,fs:24,bold:false,style:null,outline:null},stack=[],pendingSkip=0,paragraph='',stats=new Map(),blocks=[],imageCount=0,pendingImages=[];
  const imageAt=new Map(pictures.map(p=>[p.start,p]));
  const codec=()=>fonts.get(st.font)||defaultCodepage;
  const append=t=>{if(st.skip||!t)return; if(pendingSkip){let n=Math.min(pendingSkip,t.length);t=t.slice(n);pendingSkip-=n;}if(!t)return;paragraph+=t;const k=`${st.fs}|${st.bold?1:0}|${st.style??''}|${st.outline??''}`;stats.set(k,(stats.get(k)||0)+t.trim().length);};
  const flush=()=>{let value=paragraph.replace(/[\u0000-\u0008\u000b-\u001f]/g,'').trim();if(value){let k=[...stats.entries()].sort((a,b)=>b[1]-a[1])[0]?.[0]||'24|0||';const [fs,b,s,o]=k.split('|');blocks.push({kind:'text',text:value,fs:Number(fs),bold:b==='1',style:s,outline:o,anchor:i});}paragraph='';stats.clear();if(pendingImages.length){blocks.push(...pendingImages);pendingImages=[];}};
  const emitImage=p=>{if(st.skip)fail('检测到图片位于暂不支持的文档区域，未自动丢弃。');const hadText=paragraph.trim().length>0;const b={kind:'image',image:p,hadText,anchor:i};if(p.floating&&hadText){pendingImages.push(b);}else{flush();blocks.push(b);}imageCount++;};
  const special=/[{}\\]/g;
  while(i<s.length){
    const p=imageAt.get(i);if(p){emitImage(p);i=p.end;continue;}
    const c=s[i];
    if(c==='{'){stack.push(st);st={...st};i++;continue;}
    if(c==='}'){st=stack.pop()||st;i++;continue;}
    if(c!=='\\'){
      special.lastIndex=i;const n=special.exec(s);const end=n?n.index:s.length;
      if(!st.skip){const chunk=bytes.subarray(i,end);let val=decodeBytes(chunk,codec()).replace(/[\r\n]/g,'');append(val);}
      i=end;continue;
    }
    const next=s[i+1];
    if(next==="'"){
      let a=[];while(s[i]==='\\'&&s[i+1]==="'"&&/^[0-9a-f]{2}$/i.test(s.slice(i+2,i+4))){a.push(parseInt(s.slice(i+2,i+4),16));i+=4;}
      if(!a.length)fail('RTF 十六进制字符损坏');
      if(!st.skip){if(pendingSkip){let n=Math.min(pendingSkip,a.length);a=a.slice(n);pendingSkip-=n;}if(a.length){let value=decodeBytes(Uint8Array.from(a),codec());if(value.includes('\ufffd')&&codec()!==defaultCodepage)value=decodeBytes(Uint8Array.from(a),defaultCodepage);append(value);}}
      continue;
    }
    if(next==='*'){st.skip=true;i+=2;continue;}
    if(next==='{'||next==='}'||next==='\\'){append(next);i+=2;continue;}
    if(next==='~'){append('\u00a0');i+=2;continue;}if(next==='-'){append('\u00ad');i+=2;continue;}if(next==='_'){append('\u2011');i+=2;continue;}
    if(next==='\r'||next==='\n'){i+=2;if(next==='\r'&&s[i]==='\n')i++;continue;}
    const m=/^\\([a-zA-Z]+)(-?\d+)? ?/.exec(s.slice(i,i+100));if(!m){i+=2;continue;}
    i+=m[0].length;const word=m[1].toLowerCase(),n=m[2]===undefined?null:Number(m[2]);
    if(word==='bin'){if(!st.skip)fail('暂不支持正文中的二进制 RTF 数据');i+=n||0;continue;}
    if(skipDest.has(word)){st.skip=true;continue;}
    if(st.skip)continue;
    if(word==='uc'){st.uc=n??1;continue;}
    if(word==='u'){pendingSkip=0;append(String.fromCharCode((n??0)&65535));pendingSkip=st.uc;continue;}
    if(word==='f'&&n!==null)st.font=n;else if(word==='fs'&&n!==null)st.fs=n;else if(word==='b')st.bold=n!==0;else if(word==='plain'){st.fs=24;st.bold=false;st.font=defaultFont;}else if(word==='s')st.style=n;else if(word==='outlinelevel')st.outline=n;else if(word==='pard'){st.style=null;st.outline=null;}
    else if(word==='par'||word==='page'||word==='sect'){flush();pendingSkip=0;}
    else if(word==='line'){append('\n');}else if(word==='tab'){append('\t');}else if(word==='emdash'){append('—');}else if(word==='endash'){append('–');}else if(word==='bullet'){append('•');}else if(word==='lquote'){append('‘');}else if(word==='rquote'){append('’');}else if(word==='ldblquote'){append('“');}else if(word==='rdblquote'){append('”');}
  }
  flush();if(imageCount!==pictures.length)fail(`图片验证失败：${imageCount}/${pictures.length}。未生成文件。`);
  if(!blocks.some(b=>b.kind==='text')&&!imageCount)fail('没有找到可转换的正文');return blocks;
}
export function parseRtf(input,filename='Document.rtf'){
  const bytes=input instanceof Uint8Array?input:new Uint8Array(input);if(bytes.length>256*1024*1024)fail('Web 测试版安全上限 256 MiB；请拆分文件后重试。');
  const s=decodeBytes(bytes,'windows-1252');if(!/^\s*\{\\rtf\d+\b/.test(s))fail('文件不是有效的 RTF。');
  const page=Number(s.slice(0,4096).match(/\\ansicpg(\d+)\b/)?.[1]??1252);const cp=codePageMap[page]||'windows-1252';
  const pics=identifyPictures(s);let blocks=parseRTF(s,bytes,pics.logical,cp);
  const bad=blocks.filter(x=>x.kind==='text').reduce((acc,x)=>acc+(x.text.match(/\ufffd/g)||[]).length,0);if(bad)fail(`正文中检测到 ${bad} 个无法解析的字符，已暂停，避免生成乱码。`);
  return {filename,blocks,images:pics.logical,rawPictures:pics.raw,fallbacks:pics.fallback,page};
}
function slugTitle(filename){return filename.replace(/\.[^.]+$/,'').replace(/^\s*\d+[.、_ -]+/,'').trim()||'未命名书籍';}
function headingCandidate(b,bodySize){if(!b||b.kind!=='text')return false;const t=b.text.trim();if(t.length<2||t.length>32||/[。！？!?；;…：:]$/.test(t)||/^\d+$/.test(t))return false;return b.outline!==''&&Number(b.outline)<9||b.fs>bodySize||b.bold||b.style!==''&&Number(b.style)>0;}
export function prepareBook(doc,customTitle){
  let blocks=doc.blocks.map(b=>({...b}));let counts=new Map();for(const b of blocks)if(b.kind==='text'&&b.text.length>35)counts.set(b.fs,(counts.get(b.fs)||0)+b.text.length);const bodySize=[...counts.entries()].sort((a,b)=>b[1]-a[1])[0]?.[0]??24;
  const firstIndex=blocks.findIndex(b=>b.kind==='text');const first=blocks[firstIndex];const titleLike=first&&first.text.length<=42&&!/[。！？!?；;]$/.test(first.text)&&headingCandidate(first,bodySize);let title=(customTitle|| (titleLike?first.text:slugTitle(doc.filename))).trim();if(titleLike)blocks.splice(firstIndex,1);
  for(const b of blocks)if(b.kind==='text')b.kind=headingCandidate(b,bodySize)?'heading':'paragraph';
  return {title,blocks,rawPictures:doc.rawPictures,fallbacks:doc.fallbacks,imageCount:doc.images.length,headingCount:blocks.filter(x=>x.kind==='heading').length};
}
// ZIP STORE: no compression dependency or network, first entry mimetype uncompressed per EPUB spec.
const crcTable=new Uint32Array(256);for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=(c&1)?0xedb88320^(c>>>1):c>>>1;crcTable[n]=c>>>0;}
function crc32(data){let c=0xffffffff;for(let i=0;i<data.length;i++)c=crcTable[(c^data[i])&255]^(c>>>8);return (c^0xffffffff)>>>0;}
function zipStore(entries){let offset=0;const local=[],central=[];let cdSize=0;for(const [filename,value] of entries){const name=te.encode(filename),data=typeof value==='string'?te.encode(value):value,crc=crc32(data);const l=new Uint8Array(30+name.length),d=new DataView(l.buffer);d.setUint32(0,0x04034b50,true);d.setUint16(4,20,true);d.setUint16(6,0x800,true);d.setUint16(12,0x21,true);d.setUint32(14,crc,true);d.setUint32(18,data.length,true);d.setUint32(22,data.length,true);d.setUint16(26,name.length,true);l.set(name,30);local.push(l,data);const c=new Uint8Array(46+name.length),v=new DataView(c.buffer);v.setUint32(0,0x02014b50,true);v.setUint16(4,20,true);v.setUint16(6,20,true);v.setUint16(8,0x800,true);v.setUint16(14,0x21,true);v.setUint32(16,crc,true);v.setUint32(20,data.length,true);v.setUint32(24,data.length,true);v.setUint16(28,name.length,true);v.setUint32(42,offset,true);c.set(name,46);central.push(c);cdSize+=c.length;offset+=l.length+data.length;}const end=new Uint8Array(22),v=new DataView(end.buffer);v.setUint32(0,0x06054b50,true);v.setUint16(8,entries.length,true);v.setUint16(10,entries.length,true);v.setUint32(12,cdSize,true);v.setUint32(16,offset,true);return new Blob([...local,...central,end],{type:'application/epub+zip'});}
const css='p{text-indent:2em;line-height:1.75;margin:.45em 0}h1{text-align:center;font-size:1.6em}h2{font-size:1.25em;margin:1.6em 0 .8em}img{max-width:100%;height:auto}';
export function makeEpub(book){
  const title=esc(book.title),id='urn:uuid:'+(globalThis.crypto?.randomUUID?.()||Date.now()+'-'+Math.random()),images=[],headings=[];let body=`<h1>${title}</h1>`;
  let idx=0;for(const block of book.blocks){if(block.kind==='image'){const p=block.image,filename=`pic${images.length}.${p.ext}`;images.push([filename,p.bytes,p.ext]);body+=`<div><img src="${filename}" alt="图片 ${images.length}" style="width:100%;height:auto" /></div>`;}else if(block.kind==='heading'){let key='s'+(++idx);headings.push({key,title:block.text});body+=`<h2 id="${key}">${esc(block.text)}</h2>`;}else body+=`<p>${esc(block.text).replace(/\n/g,'<br />')}</p>`;}
  if(images.length!==book.imageCount)fail('EPUB 图片数量检查失败');
  let xhtml=`<?xml version="1.0" encoding="UTF-8"?><html xmlns="http://www.w3.org/1999/xhtml" xml:lang="zh-CN"><head><title>${title}</title><style type="text/css">${css}</style></head><body>${body}</body></html>`;
  const ncxitems=(headings.length?headings:[{title:book.title,key:''}]).map((h,i)=>`<navPoint id="np${i+1}" playOrder="${i+1}"><navLabel><text>${esc(h.title)}</text></navLabel><content src="book.xhtml${h.key?'#'+h.key:''}"/></navPoint>`).join('');
  const ncx=`<?xml version="1.0" encoding="UTF-8"?><ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1" xml:lang="zh-CN"><head><meta name="dtb:uid" content="${esc(id)}"/><meta name="dtb:depth" content="1"/><meta name="dtb:totalPageCount" content="0"/><meta name="dtb:maxPageNumber" content="0"/></head><docTitle><text>${title}</text></docTitle><navMap>${ncxitems}</navMap></ncx>`;
  const opf=`<?xml version="1.0" encoding="UTF-8"?><package xmlns="http://www.idpf.org/2007/opf" version="2.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">${esc(id)}</dc:identifier><dc:title>${title}</dc:title><dc:language>zh-CN</dc:language>${book.author?'<dc:creator>'+esc(book.author)+'</dc:creator>':''}${book.cover?'<meta name="cover" content="cover-image"/>':''}</metadata><manifest>${book.cover?'<item id="cover-image" href="cover.png" media-type="image/png"/>':''}${images.map(([n,,ext],i)=>`<item id="pic${i}" href="${n}" media-type="image/${ext==='jpg'?'jpeg':'png'}"/>`).join('')}<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/><item id="b" href="book.xhtml" media-type="application/xhtml+xml"/></manifest><spine toc="ncx"><itemref idref="b"/></spine></package>`;
  const container='<?xml version="1.0" encoding="UTF-8"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>';
  const blob=zipStore([['mimetype','application/epub+zip'],['META-INF/container.xml',container],['book.opf',opf],['toc.ncx',ncx],['book.xhtml',xhtml],...(book.cover?[['cover.png',book.cover]]:[]),...images.map(([name,bytes])=>[name,bytes])]);return {blob,headings:headings.map(h=>h.title),imageCount:images.length,bodyChars:book.blocks.reduce((n,b)=>n+(b.text?.length||0),0),xhtml};
}
export function plainTextDoc(text,filename){return {filename,blocks:text.split(/\r?\n/).filter(x=>x.trim()).map(t=>({kind:'text',text:t.trim(),fs:24,bold:false,style:'',outline:''})),images:[],rawPictures:0,fallbacks:0,page:65001};}
