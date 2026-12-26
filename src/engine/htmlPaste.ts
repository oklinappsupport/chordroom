// Pure, DOM-free converter from clipboard HTML (Google Docs, Word, Apple Notes, webpages)
// into plain text that keeps line breaks and chord spacing intact.

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ensp: ' ',
  emsp: '  ',
  thinsp: ' ',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  flat: '♭',
  sharp: '♯',
  tab: '\t',
  newline: '\n',
};

function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, ent: string) => {
    const low = ent.toLowerCase();
    if (low.startsWith('#x')) {
      const cp = parseInt(low.slice(2), 16);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
    }
    if (low.startsWith('#')) {
      const cp = parseInt(low.slice(1), 10);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
    }
    return Object.hasOwn(NAMED_ENTITIES, low) ? NAMED_ENTITIES[low] : m;
  });
}

/**
 * Convert clipboard HTML to plain text preserving chord alignment and paragraph breaks.
 * Returns empty string if no meaningful text is found.
 */
export function htmlToSongText(html: string): string {
  if (!html) return '';
  let s = html
    // Remove non-content blocks completely (comments, head, scripts, styles, svg, templates).
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|head|title|meta|link|noscript|svg|template)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<meta\b[^>]*>/gi, '')
    // Preserve explicit line breaks and tabs.
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|li|tr|h[1-6]|pre|blockquote)>/gi, '\n')
    .replace(/<\/(?:td|th)>/gi, '  ')
    // Google Docs uses <span style="...white-space:pre..."> and &nbsp; or runs of literal spaces.
    .replace(/<(?:p|div|pre|tr|h[1-6]|li|blockquote)\b[^>]*>/gi, '')
    // Drop remaining tags without collapsing spaces inside text nodes.
    .replace(/<[^>]+>/g, '');

  // Decode entities (\u00a0 non-breaking spaces become regular ASCII spaces).
  s = decodeEntities(s).replace(/\u00a0/g, ' ').replace(/\r\n?/g, '\n');

  // Remove zero-width / BOM chars that Word and Google Docs sometimes insert.
  s = s.replace(/[\ufeff\u200b-\u200d]/g, '');

  // Trim trailing whitespace on each line, preserve leading spaces (chord indentation!).
  const lines = s.split('\n').map(l => l.replace(/[ \t]+$/g, ''));

  // Collapse 3+ consecutive blank lines down to 2, and trim outer blank lines.
  const out: string[] = [];
  let blanks = 0;
  for (const line of lines) {
    if (!line.trim()) {
      blanks++;
      if (blanks <= 2 && out.length > 0) out.push('');
    } else {
      blanks = 0;
      out.push(line);
    }
  }
  while (out.length && !out[out.length - 1].trim()) out.pop();
  return out.join('\n');
}

/**
 * Choose the better paste text between `plain` and `html`:
 * prefer `html` when it keeps multi-space chord alignment or extra line breaks that `plain` lost.
 */
export function pickBestPaste(plain: string, html: string): string {
  const cleanPlain = (plain ?? '').replace(/\u00a0/g, ' ').replace(/\r\n?/g, '\n');
  if (!html) return cleanPlain;
  const fromHtml = htmlToSongText(html);
  if (!fromHtml.trim()) return cleanPlain;
  if (!cleanPlain.trim()) return fromHtml;

  const plainTrim = cleanPlain.trim();
  const htmlTrim = fromHtml.trim();

  // If plain text has NO multi-space alignment gaps, or lost line breaks, prefer HTML when it has more structure.
  const multiSpace = (t: string) => (t.match(/ {2,}/g) ?? []).length;
  const lineCount = (t: string) => t.split('\n').length;

  const pLines = lineCount(plainTrim), hLines = lineCount(htmlTrim);
  const pGaps = multiSpace(plainTrim), hGaps = multiSpace(htmlTrim);

  if (hGaps > pGaps && hLines >= pLines * 0.8) return fromHtml;
  if (hLines > pLines && hLines - pLines >= 2 && pLines <= 3) return fromHtml;
  return cleanPlain;
}
