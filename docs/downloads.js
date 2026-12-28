export function fileName(r){return (r.title.replace(/[<>:"/\\|?*\u0000-\u001f]/g,'_').slice(0,120)||'book')+' - WeRead Bridge.epub'}

// Request each individual EPUB without creating extra copies or a ZIP archive.
export function requestDownloads(links){let requested=0;for(const link of links){link.click();requested++;}return requested;}
