import {test} from 'node:test';import assert from 'node:assert/strict';import {parseRtf,prepareBook,makeEpub,plainTextDoc} from '../docs/converter.js';
const enc=new TextEncoder();test('RTF metadata stays out of the body and Chinese decodes',()=>{const r=String.raw`{\rtf1\ansi\ansicpg936{\stylesheet{\*\cs18\fs24 Footer Char;}}\fs36\b \'d6\'d0\'ce\'c4\par\fs24\b0 This is the actual body.\par}`;const d=parseRtf(enc.encode(r),'x.rtf');assert.equal(d.blocks[0].text,'中文');assert.equal(d.blocks[1].text,'This is the actual body.');assert.equal(prepareBook(d).title,'中文');});
test('heading + body and EPUB zip mimetype',async()=>{const r=String.raw`{\rtf1\ansi\fs36\b Title\par\fs32 Heading one\par\fs24\b0 A sufficiently long paragraph that is normal body text.\par}`;const b=prepareBook(parseRtf(enc.encode(r),'x.rtf'));assert.equal(b.title,'Title');assert.equal(b.headingCount,1);const e=makeEpub(b);assert.deepEqual(e.headings,['Heading one']);const result=new Uint8Array(await e.blob.arrayBuffer());assert.equal(new DataView(result.buffer).getUint32(0,true),0x04034b50);assert.equal(new TextDecoder().decode(result.slice(30,38)),'mimetype');assert.equal(new TextDecoder().decode(result.slice(38,58)),'application/epub+zip')});
test('invalid input fails before conversion',()=>assert.throws(()=>parseRtf(enc.encode('not rtf'),'bad.rtf')));test('TXT keeps literal markup safe',()=>{const b=prepareBook(plainTextDoc('Line <script> & text','sample.txt'),'Safe');const r=makeEpub(b);assert.match(r.xhtml,/&lt;script&gt; &amp; text/);assert.doesNotMatch(r.xhtml,/<script>/)});
test('EPUB 2 cover and author metadata, cover not counted as body image',async()=>{
 const b=prepareBook(plainTextDoc('Actual text','sample.txt'),'Book title');
 const cover=new Uint8Array([137,80,78,71,13,10,26,10]);const e=makeEpub({...b,author:'A & B',cover});
 const bytes=new Uint8Array(await e.blob.arrayBuffer()),v=new DataView(bytes.buffer),entries={};let i=0;
 while(v.getUint32(i,true)===0x04034b50){const size=v.getUint32(i+18,true),n=v.getUint16(i+26,true),extra=v.getUint16(i+28,true),name=new TextDecoder().decode(bytes.slice(i+30,i+30+n)),start=i+30+n+extra;entries[name]=bytes.slice(start,start+size);i=start+size;}
 const opf=new TextDecoder().decode(entries['book.opf']);assert.match(opf,/<meta name="cover" content="cover-image"\/>/);assert.match(opf,/<dc:creator>A &amp; B<\/dc:creator>/);assert.match(opf,/href="cover.png"/);assert.deepEqual(entries['cover.png'],cover);assert.equal(e.imageCount,0);assert.match(e.xhtml,/Actual text/);
});
test('cover text alignment changes canvas Y position',async()=>{
 const {drawCover,defaultCover}=await import('../docs/cover.js');
 const positions=[];const ctx={fillRect(){},strokeRect(){},beginPath(){},arc(){},fill(){},measureText:t=>({width:t.length*40}),fillText:(t,x,y)=>positions.push(y)};
 const canvas={getContext:()=>ctx};const c=defaultCover('My book');
 for(const position of ['top','middle','bottom'])drawCover(canvas,{...c,position});
 assert.equal(positions.length,3);assert.ok(positions[0]<positions[1]&&positions[1]<positions[2]);
});

test('JPEG with trailing non-image bytes is valid, but missing EOI fails',async()=>{
 const {jpegBounds}=await import('../docs/converter.js');
 const jpeg=Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wgARCAACAAMDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAX/xAAVAQEBAAAAAAAAAAAAAAAAAAADBf/aAAwDAQACEAMQAAABlBJn/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABBQJ//8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAgBAwEBPwF//8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAgBAgEBPwF//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQAGPwJ//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPyF//9oADAMBAAIAAwAAABAH/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAgBAwEBPxB//8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAgBAgEBPxB//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxB//9k=','base64');
 const appended=Buffer.concat([jpeg,Buffer.from([1,2,3,255,217,42])]);
 assert.deepEqual(jpegBounds(appended),[3,2,jpeg.length]);
 assert.throws(()=>jpegBounds(jpeg.subarray(0,-2)),/JPEG 图片不完整/);
 const rtf=String.raw`{\rtf1\ansi {\pict\jpegblip `+appended.toString('hex')+'}}';
 const doc=parseRtf(enc.encode(rtf),'tail.rtf');assert.deepEqual(Buffer.from(doc.images[0].bytes),jpeg);
});
test('EPUB download filenames have the WeRead Bridge suffix without changing book names',async()=>{
 const {fileName}=await import('../docs/downloads.js');
 const book={title:'伦敦散记1'};
 assert.equal(fileName(book),'伦敦散记1 - WeRead Bridge.epub');
 assert.equal(book.title,'伦敦散记1');
 assert.equal(fileName({title:'A/B:C'}),'A_B_C - WeRead Bridge.epub');
});
test('batch download requests every individual EPUB link',async()=>{
 const {requestDownloads}=await import('../docs/downloads.js');
 const clicks=[];const items=['a.epub','b.epub','c.epub'].map(name=>({click:()=>clicks.push(name)}));
 assert.equal(requestDownloads(items),3);assert.deepEqual(clicks,['a.epub','b.epub','c.epub']);
});
