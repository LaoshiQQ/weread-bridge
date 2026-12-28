# WeRead Bridge — Web

A browser-local MIT-licensed RTF/TXT to EPUB 2.0 converter with cover editor, batch conversion, independent or merged books, original JPEG/PNG retention, chapter detection, and local conversion history. No account, extension, API key, document backend, or telemetry. No association with WeRead.

## Use
Serve docs/ over a static HTTPS host. Choose one or more RTF/TXT files, convert, review/edit the book and cover, then download individual EPUBs or use Download all converted files. Downloads use the filename suffix ` - WeRead Bridge.epub` without changing the book title. The browser may ask permission for multiple downloads; use individual downloads if necessary. Use WeRead's own import flow on a phone or its official upload website on a computer. The site does not upload automatically.

## PWA and limitations
The manifest and service worker allow supported browsers to add the website to the home screen and cache static conversion assets. Source files remain local; large image-heavy files may exceed a phone's available memory. The 256 MiB ceiling is per source file; unsupported or malformed images pause conversion instead of dropping them. EPUB reading availability depends on the device and WeRead version. DOCX/PDF/EPUB source conversion is not implemented. The historical HTML/Markdown API beta is retained in Git history, not in the web deployment.

## Tests
node --test tests/converter.test.mjs

## Online
https://laoshiqq.github.io/weread-bridge/

GitHub Pages publishing source: main branch, /docs folder.
