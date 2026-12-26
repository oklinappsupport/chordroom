// Client-side file & clipboard helpers for mobile-friendly importing.
// - Plain text (.txt, .pro, .cho, .chopro, .chordpro, .crd, .md)
// - Word documents (.docx) via zero-dependency ZIP + DecompressionStream
// - Rich Text (.rtf) via lightweight parser
// - Text-based PDFs (.pdf) via lazy-loaded pdfjs-dist (0 bytes added to initial bundle)
// - Smart clipboard paste (HTML + plain text via htmlPaste)
import { htmlToSongText, pickBestPaste } from '../engine';

export const MAX_TEXT_FILE_BYTES = 200_000;
export const MAX_DOC_FILE_BYTES = 10_000_000; // PDFs and DOCX can hold embedded fonts/images while text stays tiny

/** Read clipboard using HTML + plain text when available (falls back to readText on older browsers). */
export async function readClipboardSong(): Promise<string> {
  const cb = navigator.clipboard;
  if (!cb) throw new Error('Clipboard access isn’t available on this browser — paste into the text box instead.');
  if (typeof cb.read === 'function') {
    try {
      const items = await cb.read();
      let plain = '';
      let html = '';
      for (const item of items) {
        if (!plain && item.types.includes('text/plain')) {
          plain = await (await item.getType('text/plain')).text();
        }
        if (!html && item.types.includes('text/html')) {
          html = await (await item.getType('text/html')).text();
        }
      }
      const picked = pickBestPaste(plain, html);
      if (picked) return picked;
    } catch {
      // Some browsers (e.g. Safari or restricted permissions) reject read() — fall back to readText().
    }
  }
  if (typeof cb.readText === 'function') {
    return (await cb.readText()).replace(/\u00a0/g, ' ').replace(/\r\n?/g, '\n');
  }
  throw new Error('Tap inside the text box and choose Paste.');
}

function decodeXmlEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (m, ent: string) => {
    const low = ent.toLowerCase();
    if (low === 'amp') return '&';
    if (low === 'lt') return '<';
    if (low === 'gt') return '>';
    if (low === 'quot') return '"';
    if (low === 'apos') return "'";
    if (low.startsWith('#x')) {
      const cp = parseInt(low.slice(2), 16);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
    }
    if (low.startsWith('#')) {
      const cp = parseInt(low.slice(1), 10);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
    }
    return m;
  });
}

/** Extract plain text from Word `word/document.xml`, preserving tabs, line breaks, and spaces. */
export function extractDocxXml(xml: string): string {
  const paras: string[] = [];
  const pRe = /<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g;
  let pm: RegExpExecArray | null;
  while ((pm = pRe.exec(xml))) {
    const body = pm[1];
    let line = '';
    const tokRe = /<w:t(?:\s+[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\b[^/]*\/>|<w:br\b[^/]*\/>|<w:cr\b[^/]*\/>/g;
    let tm: RegExpExecArray | null;
    while ((tm = tokRe.exec(body))) {
      if (tm[1] !== undefined) line += decodeXmlEntities(tm[1]);
      else if (tm[0].startsWith('<w:tab')) line += '\t';
      else line += '\n';
    }
    paras.push(line.replace(/[ \t]+$/g, ''));
  }
  return paras.join('\n').replace(/^\ufeff/, '').trimEnd();
}

/** Minimal ZIP reader for `word/document.xml` using the browser's built-in DecompressionStream. */
async function readZipEntry(buf: ArrayBuffer, entryName: string): Promise<Uint8Array> {
  const bytes = new Uint8Array(buf);
  const view = new DataView(buf);
  // Locate End of Central Directory (signature 0x06054b50) scanning backwards.
  const minOffset = Math.max(0, bytes.length - 65_557);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= minOffset; i--) {
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('This file does not look like a valid .docx document.');

  const total = view.getUint16(eocd + 10, true);
  let off = view.getUint32(eocd + 16, true);
  const dec = new TextDecoder('utf-8');

  for (let i = 0; i < total && off + 46 <= bytes.length; i++) {
    if (view.getUint32(off, true) !== 0x02014b50) break;
    const method = view.getUint16(off + 10, true);
    const compSize = view.getUint32(off + 20, true);
    const nameLen = view.getUint16(off + 28, true);
    const extraLen = view.getUint16(off + 30, true);
    const commentLen = view.getUint16(off + 32, true);
    const localOff = view.getUint32(off + 42, true);
    const name = dec.decode(bytes.subarray(off + 46, off + 46 + nameLen));
    off += 46 + nameLen + extraLen + commentLen;
    if (name !== entryName) continue;

    if (localOff + 30 > bytes.length || view.getUint32(localOff, true) !== 0x04034b50) {
      throw new Error('Could not read the .docx archive.');
    }
    const lhNameLen = view.getUint16(localOff + 26, true);
    const lhExtraLen = view.getUint16(localOff + 28, true);
    const dataStart = localOff + 30 + lhNameLen + lhExtraLen;
    const raw = bytes.subarray(dataStart, dataStart + compSize);
    if (method === 0) return raw;
    if (method === 8) {
      if (typeof DecompressionStream !== 'function') {
        throw new Error('Your browser cannot unpack .docx files directly — open it in Google Docs or Word and paste the text.');
      }
      const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      return new Uint8Array(await new Response(stream).arrayBuffer());
    }
    throw new Error('Unsupported compression format inside .docx file.');
  }
  throw new Error('No document text found inside this .docx file.');
}

async function readDocxFile(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  const xmlBytes = await readZipEntry(buf, 'word/document.xml');
  const text = extractDocxXml(new TextDecoder('utf-8').decode(xmlBytes));
  if (!text.trim()) throw new Error('This .docx file appears to have no text.');
  return text;
}

/** Lightweight RTF-to-text converter preserving paragraphs, line breaks, tabs, and Unicode escapes. */
export function rtfToText(rtf: string): string {
  const skipGroups = new Set(['fonttbl', 'colortbl', 'stylesheet', 'info', 'pict', 'object', 'header', 'footer', 'headerl', 'headerr', 'footerl', 'footerr', 'generator', 'theme', 'latentstyles', 'datastore', 'xmlnstbl', 'rsidtbl', 'listtable', 'listoverridetable', 'pnseclvl']);
  const stack: { skip: boolean; uc: number }[] = [];
  let skip = false;
  let uc = 1;
  let out = '';
  let i = 0;
  const n = rtf.length;

  while (i < n) {
    const ch = rtf[i];
    if (ch === '{') {
      stack.push({ skip, uc });
      i++;
      // Handle `{\*\dest ...}` ignorable destinations
      if (rtf[i] === '\\' && rtf[i + 1] === '*') { skip = true; i += 2; }
      continue;
    }
    if (ch === '}') {
      const prev = stack.pop();
      if (prev) { skip = prev.skip; uc = prev.uc; }
      i++;
      continue;
    }
    if (ch === '\\') {
      i++;
      if (i >= n) break;
      const next = rtf[i];
      if (next === '\\' || next === '{' || next === '}') {
        if (!skip) out += next;
        i++;
        continue;
      }
      if (next === '\n' || next === '\r') {
        if (!skip) out += '\n';
        i++;
        continue;
      }
      if (next === "'") {
        const hex = rtf.slice(i + 1, i + 3);
        if (!skip && /^[0-9a-f]{2}$/i.test(hex)) out += String.fromCharCode(parseInt(hex, 16));
        i += 3;
        continue;
      }
      if (next === '~') { if (!skip) out += ' '; i++; continue; }
      if (next === '-') { i++; continue; }
      if (next === '_') { if (!skip) out += '-'; i++; continue; }
      // Control word
      const wm = /^([a-z]+)(-?\d+)? ?/i.exec(rtf.slice(i));
      if (!wm) { i++; continue; }
      const word = wm[1].toLowerCase();
      const param = wm[2] !== undefined ? Number(wm[2]) : undefined;
      i += wm[0].length;
      if (skipGroups.has(word)) { skip = true; continue; }
      if (word === 'uc' && param !== undefined) { uc = Math.max(0, param); continue; }
      if (skip) continue;
      if (word === 'par' || word === 'line') out += '\n';
      else if (word === 'tab') out += '\t';
      else if (word === 'emdash') out += '—';
      else if (word === 'endash') out += '–';
      else if (word === 'lquote') out += '‘';
      else if (word === 'rquote') out += '’';
      else if (word === 'ldblquote') out += '“';
      else if (word === 'rdblquote') out += '”';
      else if (word === 'u' && param !== undefined) {
        const cp = param < 0 ? param + 65536 : param;
        out += String.fromCharCode(cp);
        // Skip `uc` ANSI fallback bytes/chars right after `\uN`.
        for (let k = 0; k < uc && i < n; k++) {
          if (rtf[i] === '\\' && rtf[i + 1] === "'") i += 4;
          else if (rtf[i] !== '{' && rtf[i] !== '}' && rtf[i] !== '\\') i++;
          else break;
        }
      }
      continue;
    }
    if (ch !== '\r' && ch !== '\n' && !skip) out += ch;
    i++;
  }
  return out.replace(/\u00a0/g, ' ').split('\n').map(l => l.replace(/[ \t]+$/g, '')).join('\n').trimEnd();
}

interface PdfTextRun { str: string; x: number; y: number; w: number; h: number }

/** Convert positioned PDF text runs on one page into spaced plain text lines (keeps chords aligned over lyrics). */
function pdfRunsToText(runs: PdfTextRun[]): string {
  const usable = runs.filter(r => r.str.length > 0 && r.str.trim().length > 0);
  if (!usable.length) return '';

  // Typical font height drives both line grouping tolerance and approximate character width.
  const heights = usable.map(r => Math.abs(r.h) || 10).sort((a, b) => a - b);
  const medH = heights[Math.floor(heights.length / 2)] || 10;
  const lineTol = Math.max(2, medH * 0.45);

  // Group into lines sorted top-to-bottom (higher PDF y first).
  const sorted = usable.slice().sort((a, b) => b.y - a.y || a.x - b.x);
  const lines: { y: number; runs: PdfTextRun[] }[] = [];
  for (const r of sorted) {
    const last = lines[lines.length - 1];
    if (last && Math.abs(r.y - last.y) <= lineTol) last.runs.push(r);
    else lines.push({ y: r.y, runs: [r] });
  }

  // Estimate average monospace-equivalent character width from multi-char runs (fall back to 0.52 * medH).
  const samples = usable
    .filter(r => r.w > 0 && r.str.trim().length >= 2)
    .map(r => r.w / Array.from(r.str).reduce((n, c) => n + (c.charCodeAt(0) > 0x2e7f ? 2 : 1), 0))
    .sort((a, b) => a - b);
  const charW = samples.length ? Math.max(2, samples[Math.floor(samples.length / 2)]) : Math.max(3, medH * 0.52);

  // Find left margin so indented chord lines keep their relative offset from the first word.
  const leftMargin = Math.min(...usable.map(r => r.x));

  const out: string[] = [];
  let prevY: number | null = null;
  for (const line of lines) {
    if (prevY !== null && prevY - line.y > medH * 1.9) out.push('');
    prevY = line.y;
    line.runs.sort((a, b) => a.x - b.x);

    let text = '';
    let cursorX = leftMargin;
    for (const r of line.runs) {
      const gap = r.x - cursorX;
      if (gap > charW * 0.65) {
        const spaces = Math.min(80, Math.max(1, Math.round(gap / charW)));
        text += ' '.repeat(spaces);
      } else if (text && !/\s$/.test(text) && !/^\s/.test(r.str) && gap > charW * 0.22) {
        text += ' ';
      }
      text += r.str;
      cursorX = Math.max(cursorX, r.x + (r.w || Array.from(r.str).length * charW));
    }
    out.push(text.replace(/[ \t]+$/g, ''));
  }
  return out.join('\n');
}

/** Lazy-load pdfjs-dist only when the user actually chooses a PDF file. */
async function readPdfFile(file: File): Promise<string> {
  const [{ getDocument, GlobalWorkerOptions }, workerUrl] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]);
  GlobalWorkerOptions.workerSrc = workerUrl.default;

  const data = new Uint8Array(await file.arrayBuffer());
  const task = getDocument({ data, useSystemFonts: true });
  const doc = await task.promise;
  const maxPages = Math.min(doc.numPages, 25);
  const pages: string[] = [];
  for (let p = 1; p <= maxPages; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    const runs: PdfTextRun[] = [];
    for (const item of content.items) {
      if (!('str' in item)) continue;
      const str = item.str;
      if (!str) continue;
      runs.push({
        str,
        x: item.transform[4] ?? 0,
        y: item.transform[5] ?? 0,
        w: item.width ?? 0,
        h: item.height || Math.hypot(item.transform[0] ?? 0, item.transform[1] ?? 0) || 10,
      });
    }
    const pageText = pdfRunsToText(runs);
    if (pageText.trim()) pages.push(pageText);
  }
  await task.destroy().catch(() => {});
  const joined = pages.join('\n\n').trim();
  if (joined.replace(/\s+/g, '').length < 10) {
    throw new Error('This PDF looks like a scanned image with no selectable text. Try copying the text with Live Text / Google Lens and tapping Paste.');
  }
  return joined;
}

/** Read any supported song file (.txt, .pro, .cho, .docx, .rtf, .pdf, .html) into chord-aligned plain text. */
export async function readImportFile(file: File): Promise<string> {
  const name = file.name.toLowerCase();
  const isPdf = name.endsWith('.pdf') || file.type === 'application/pdf';
  const isDocx = name.endsWith('.docx') || file.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  const isRtf = name.endsWith('.rtf') || file.type === 'application/rtf' || file.type === 'text/rtf';
  const isHtml = name.endsWith('.html') || name.endsWith('.htm') || file.type === 'text/html';

  const limit = isPdf || isDocx ? MAX_DOC_FILE_BYTES : MAX_TEXT_FILE_BYTES;
  if (file.size > limit) {
    throw new Error(`too large (max ${Math.round(limit / (limit >= 1_000_000 ? 1_000_000 : 1000))}${limit >= 1_000_000 ? ' MB' : ' KB'})`);
  }
  if (isPdf) return readPdfFile(file);
  if (isDocx) return readDocxFile(file);
  if (isRtf) return rtfToText(await file.text());
  if (isHtml) return htmlToSongText(await file.text());
  return (await file.text()).replace(/^\ufeff/, '').replace(/\u00a0/g, ' ').replace(/\r\n?/g, '\n');
}
