import { describe, expect, it } from 'vitest';
import { htmlToSongText, importSongText, pickBestPaste } from '../src/engine';
import { parseGoogleDocId } from '../src/shared/room';
import { extractDocxXml, rtfToText } from '../src/app/importFile';

describe('smart HTML paste', () => {
  it('preserves line breaks and non-breaking chord spacing from Google Docs / Word HTML', () => {
    const html = '<style>p{margin:0}</style><p><span>G&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;D</span></p><p><span>Amazing grace</span></p>';
    expect(htmlToSongText(html)).toBe('G      D\nAmazing grace');
  });

  it('strips scripts/comments and handles <br> and entities', () => {
    const html = '<!-- secret --><script>alert(1)</script><div>Verse 1<br>C&nbsp;&nbsp;&nbsp;G &amp; F<br>&#x4e3b;&#x6b4c;</div>';
    expect(htmlToSongText(html)).toBe('Verse 1\nC   G & F\n主歌');
  });

  it('prefers HTML over plain text when HTML kept chord spacing that plain text lost', () => {
    const plain = 'G D\nAmazing grace';
    const html = '<p>G&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;D</p><p>Amazing grace</p>';
    expect(pickBestPaste(plain, html)).toBe('G      D\nAmazing grace');
  });

  it('falls back to plain text when plain text already has good spacing', () => {
    const plain = 'G      D\nAmazing grace';
    const html = '<p>G D</p><p>Amazing grace</p>';
    expect(pickBestPaste(plain, html)).toBe(plain);
  });
});

describe('Google Docs link parsing', () => {
  it('extracts IDs from standard Google Docs URLs', () => {
    const id = '1aBcDeFgHiJkLmNoPqRsTuVwXyZ_0123456789';
    expect(parseGoogleDocId(`https://docs.google.com/document/d/${id}/edit?usp=sharing`)).toBe(id);
    expect(parseGoogleDocId(`docs.google.com/document/u/0/d/${id}/view`)).toBe(id);
  });

  it('rejects non-Google-Docs hosts, invalid paths, and short IDs', () => {
    expect(parseGoogleDocId('https://evil.com/document/d/1aBcDeFgHiJkLmNoPqRsTuVwXyZ')).toBeNull();
    expect(parseGoogleDocId('https://docs.google.com/spreadsheets/d/1aBcDeFgHiJkLmNoPqRsTuVwXyZ')).toBeNull();
    expect(parseGoogleDocId('https://docs.google.com/document/d/short/edit')).toBeNull();
    expect(parseGoogleDocId('not a url')).toBeNull();
  });
});

describe('DOCX XML and RTF extraction', () => {
  it('extracts Word paragraphs, tabs, breaks, and entities', () => {
    const xml = '<w:document><w:body>'
      + '<w:p><w:r><w:t xml:space="preserve">G</w:t><w:tab/><w:t>D</w:t></w:r></w:p>'
      + '<w:p><w:r><w:t>Amazing &amp; sweet</w:t><w:br/><w:t>Line 2</w:t></w:r></w:p>'
      + '</w:body></w:document>';
    expect(extractDocxXml(xml)).toBe('G\tD\nAmazing & sweet\nLine 2');
  });

  it('extracts RTF paragraphs, tabs, and Unicode (CJK) escapes while skipping font table', () => {
    const rtf = '{\\rtf1\\ansi{\\fonttbl{\\f0 Arial;}}\\uc1 G\\tab D\\par Amazing \\u20027? grace\\line End}';
    expect(rtfToText(rtf)).toBe('G\tD\nAmazing 主 grace\nEnd');
  });
});

describe('auto-removing empty sections on import', () => {
  it('removes empty trailing sections from preview and reports them in warnings when enabled', () => {
    const text = ['My Song', '', '[Verse]', 'G', 'Line one', '', 'Chorus -', '', 'Bridge 1 -', '', 'Bridge 2 -', ''].join('\n');
    const r = importSongText(text, undefined, { dropEmptySections: true });
    const secs = r.song.lines.filter(l => l.type === 'section').map(l => l.label);
    expect(secs).toEqual(['Verse']);
    expect(r.warnings.some(w => w.includes('Removed 3 empty sections') && w.includes('Bridge 1'))).toBe(true);
  });

  it('keeps empty sections by default (when editing existing songs or parsing raw cues)', () => {
    const text = '{title: T}\n{start_of_verse: Verse}\n[G]Line\n{end_of_verse}\n{start_of_chorus: Chorus}\n{end_of_chorus}';
    const kept = importSongText(text);
    expect(kept.song.lines.filter(l => l.type === 'section')).toHaveLength(2);
    const dropped = importSongText(text, undefined, { dropEmptySections: true });
    expect(dropped.song.lines.filter(l => l.type === 'section')).toHaveLength(1);
    expect(dropped.warnings.some(w => w.includes('Removed 1 empty section'))).toBe(true);
  });
});
