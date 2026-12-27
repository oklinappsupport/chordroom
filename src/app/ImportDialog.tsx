import { useEffect, useMemo, useRef, useState } from 'react';
import { ALL_KEYS_MAJOR, ALL_KEYS_MINOR, asTimeSig, importSongText, insertGridBlock, newGrid, pickBestPaste, replaceGridBlock, songToChordPro, splitSongs, type GridSection, type ImportResult } from '../engine';
import { parseGoogleDocId, type SetlistItem } from '../shared/room';
import { GridEditor } from './GridEditor';
import { readClipboardSong, readImportFile } from './importFile';
import { SongSheet } from './SongSheet';
import { ask, uid } from './util';

interface Draft { id: string; source: string; text: string; title?: string; key?: string; lyricsOnly?: boolean }

const ACCEPT = '.txt,.pro,.cho,.chopro,.chordpro,.crd,.md,.docx,.rtf,.pdf,.html,.htm,text/plain,text/html,application/pdf,application/rtf,application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const DEMO = import.meta.env.MODE === 'preview';

const SAMPLE = `Amazing Grace
Key: G

Verse 1
G              D
Amazing grace, how sweet the sound
G                   C    G
That saved a wretch like me

Chorus
G                D
I once was lost, but now am found
G                  C        G
Was blind, but now I see`;

const chordCount = (song: { lines: { type: string; segments?: { chord: string | null }[] }[] }) =>
  song.lines.reduce((n, l) => n + (l.type === 'lyric' ? (l.segments ?? []).filter(x => x.chord).length : l.type === 'grid' ? 1 : 0), 0);

export function ImportDialog({ editing, onSave, onClose }: {
  editing?: SetlistItem;
  /** Send one song to the session. Rejects with the reason if the server refuses it. */
  onSave: (item: SetlistItem) => Promise<void>;
  onClose: () => void;
}) {
  const [drafts, setDrafts] = useState<Draft[]>(() =>
    editing ? [{ id: editing.id, source: 'edit', text: editing.chordpro }] : [{ id: uid(), source: 'paste', text: '' }],
  );
  const [active, setActive] = useState(0);
  const [dragging, setDragging] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const caret = useRef<number | null>(null);
  const [gridEdit, setGridEdit] = useState<null | { n: number | null; grid: GridSection; text: string; at: number }>(null);
  const [mode, setMode] = useState<'song' | 'note'>(editing?.kind === 'note' ? 'note' : 'song');
  const isNote = mode === 'note';
  const [saving, setSaving] = useState(false);
  const [saveErr, setSaveErr] = useState('');
  const [busyMsg, setBusyMsg] = useState('');
  const [gdocUrl, setGdocUrl] = useState('');
  const idx = Math.min(active, Math.max(0, drafts.length - 1));
  const draft = drafts[idx];

  const results: ImportResult[] = useMemo(() => drafts.map(d => importSongText(d.text, d.source.includes('.') ? d.source : undefined, { lyricsOnly: d.lyricsOnly || isNote, dropEmptySections: !editing })), [drafts, isNote, editing]);
  const result = results[idx];

  const finalSong = (d: Draft, r: ImportResult) => ({ ...r.song, title: d.title ?? r.song.title, key: isNote ? undefined : d.key ?? r.song.key });

  const update = (patch: Partial<Draft>) => setDrafts(ds => ds.map((d, i) => (i === idx ? { ...d, ...patch } : d)));

  const isDirty = editing
    ? drafts.some(d => d.text !== editing.chordpro || d.title !== undefined || d.key !== undefined)
    : drafts.some(d => d.text.trim() !== '' || d.title !== undefined || d.key !== undefined);
  const closeRef = useRef<() => void>(() => {});
  const requestClose = () => {
    if (saving) return;
    if (isDirty && !ask('Discard your unsaved changes?')) return;
    onClose();
  };
  closeRef.current = requestClose;
  useEffect(() => {
    if (gridEdit) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); closeRef.current(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [gridEdit]);

  function applyImportedText(text: string, source: string) {
    const parts = splitSongs(text).filter(p => p.trim());
    if (!parts.length) return false;
    if (parts.length > 1 && !editing) {
      setDrafts(ds => {
        const keep = ds.filter((d, i) => i !== idx && d.text.trim());
        setActive(keep.length);
        return [...keep, ...parts.map(p => ({ id: uid(), source, text: p }))];
      });
      return true;
    }
    if (!draft.text.trim()) {
      update({ text: parts[0], source, title: undefined, key: undefined });
    } else if (!editing) {
      setDrafts(ds => {
        setActive(ds.length);
        return [...ds, { id: uid(), source, text: parts[0] }];
      });
    } else {
      update({ text: parts[0] });
    }
    return true;
  }

  async function addFiles(files: FileList | File[]) {
    const all = Array.from(files);
    if (!all.length) return;
    const loaded: Draft[] = [];
    const errors: string[] = [];
    setSaveErr('');
    for (const f of all) {
      setBusyMsg(`Reading ${f.name}…`);
      try {
        const text = await readImportFile(f);
        const parts = splitSongs(text).filter(p => p.trim());
        if (!parts.length) errors.push(`${f.name}: no text found`);
        else for (const part of parts) loaded.push({ id: uid(), source: f.name, text: part });
      } catch (e) {
        errors.push(`${f.name}: ${(e as Error).message}`);
      }
    }
    setBusyMsg('');
    if (errors.length) setSaveErr(errors.join(' · '));
    if (!loaded.length) return;
    setDrafts(ds => {
      const keep = ds.filter(d => d.text.trim());
      setActive(keep.length);
      return [...keep, ...loaded];
    });
  }

  async function pasteClipboard() {
    setSaveErr('');
    setBusyMsg('Reading clipboard…');
    try {
      const text = await readClipboardSong();
      if (!text.trim()) { setSaveErr('Your clipboard is empty.'); return; }
      applyImportedText(text, 'paste');
    } catch (e) {
      setSaveErr((e as Error).message || 'Could not read clipboard — paste into the text box instead.');
    } finally {
      setBusyMsg('');
    }
  }

  async function importGoogleDoc(e?: React.FormEvent) {
    e?.preventDefault();
    const raw = gdocUrl.trim();
    if (!raw) return;
    setSaveErr('');
    if (!parseGoogleDocId(raw)) {
      setSaveErr('Paste a Google Docs link (docs.google.com/document/d/…).');
      return;
    }
    if (DEMO) {
      setSaveErr('Google Docs link import works on the live site (not in offline preview). Copy and paste the text instead.');
      return;
    }
    setBusyMsg('Fetching Google Doc…');
    try {
      const res = await fetch('/api/import/gdoc', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ url: raw }),
      });
      const data = (await res.json().catch(() => ({}))) as { text?: string; error?: string };
      if (!res.ok || !data.text) throw new Error(data.error ?? 'Could not import that Google Doc.');
      if (!applyImportedText(data.text, 'gdoc.txt')) throw new Error('That Google Doc appears to be empty.');
      setGdocUrl('');
    } catch (err) {
      setSaveErr((err as Error).message);
    } finally {
      setBusyMsg('');
    }
  }

  function onPasteText(text: string) {
    const parts = splitSongs(text);
    if (parts.length > 1 && !editing) {
      setDrafts(ds => {
        const keep = ds.filter((d, i) => i !== idx && d.text.trim());
        setActive(keep.length);
        return [...keep, ...parts.map(p => ({ id: uid(), source: 'paste', text: p }))];
      });
      return true;
    }
    return false;
  }

  /** Send the songs one by one. A song the server accepts leaves the dialog; the first refusal stays open with the reason, so nothing typed is lost. */
  async function save() {
    const todo = drafts
      .map((d, i) => ({ d, r: results[i] }))
      .filter(({ d }) => d.text.trim());
    const saved = new Set<string>();
    setSaving(true);
    setSaveErr('');
    for (const { d, r } of todo) {
      const song = finalSong(d, r);
      const item: SetlistItem = {
        id: editing ? editing.id : uid(),
        chordpro: songToChordPro(song),
        // the song lives as ChordPro from here on; the original paste is not kept
        source: '',
        title: song.title,
        originalKey: song.key,
        officialKey: editing?.officialKey && editing.originalKey === song.key ? editing.officialKey : song.key,
        note: editing?.note,
        ...(isNote ? { kind: 'note' as const } : {}),
      };
      try { await onSave(item); } catch (e) {
        const remaining = drafts.filter(x => !saved.has(x.id));
        const failIdx = remaining.findIndex(x => x.id === d.id);
        setActive(failIdx >= 0 ? failIdx : 0);
        setSaving(false);
        setSaveErr(`“${song.title || 'Untitled'}” was not saved: ${(e as Error).message}`);
        return;
      }
      saved.add(d.id);
      setDrafts(ds => ds.filter(x => x.id !== d.id)); // saved: take it out of the dialog
    }
    setSaving(false);
    onClose();
  }

  const song = finalSong(draft, result);

  /** Open the bar editor for a new section. Chords-over-lyrics text is converted to ChordPro first (bars live in ChordPro). */
  function addGrid() {
    let text = draft.text;
    let at = caret.current;
    if (text.trim() && result.format === 'chords-over-lyrics') {
      text = songToChordPro(song);
      at = null;
    }
    if (at === null || at > text.length) { const i = text.indexOf('\n\n'); at = i < 0 ? text.length : i + 2; } // after the title/key lines
    setGridEdit({ n: null, grid: newGrid('instrumental', asTimeSig(song.time)), text, at });
  }
  function openGrid(n: number) {
    const found = (() => { let k = -1; for (const l of song.lines) if (l.type === 'grid' && ++k === n) return l.grid; return null; })();
    if (found) setGridEdit({ n, grid: found, text: draft.text, at: 0 });
  }
  const hasText = drafts.some(d => d.text.trim());

  return (
    <div className="modal-back" onMouseDown={e => e.target === e.currentTarget && requestClose()}>
      <div className="modal import" role="dialog" aria-label={editing ? 'Edit song' : 'Add songs'}>
        <div className="modal-head">
          <h3>{editing ? 'Edit song' : isNote ? 'Add a note' : 'Add songs'}</h3>
          {!editing && (
            <div className="seg-toggle" role="group" aria-label="What to add">
              <button className={!isNote ? 'on' : ''} onClick={() => setMode('song')}>Songs</button>
              <button className={isNote ? 'on' : ''} onClick={() => setMode('note')} title="A page of plain text in the setlist: announcements, prayer, order of service">Notes</button>
            </div>
          )}
          {!editing && !isNote && (
            <div className="row gap-s">
              <button className="btn ghost" onClick={() => fileRef.current?.click()}>Choose files…</button>
              <input ref={fileRef} type="file" multiple accept={ACCEPT} hidden onChange={e => {
                const files = e.currentTarget.files ? Array.from(e.currentTarget.files) : [];
                e.currentTarget.value = '';
                if (files.length) void addFiles(files);
              }} />
            </div>
          )}
          <button className="btn icon" aria-label="Close" onClick={requestClose}>✕</button>
        </div>

        {drafts.length > 1 && (
          <div className="tabs">
            {drafts.map((d, i) => {
              const title = finalSong(d, results[i]).title || 'Untitled';
              return (
                <div key={d.id} className={'tab-wrap' + (i === idx ? ' on' : '')}>
                  <button type="button" className="tab" aria-pressed={i === idx} onClick={() => { caret.current = null; setActive(i); }}>
                    {title}
                    {results[i].warnings.length > 0 && <span className="dot warn" aria-label="Has warnings" />}
                  </button>
                  <button type="button" className="tab-x" aria-label={`Remove ${title}`} onClick={() => { caret.current = null; setDrafts(ds => ds.filter((_, j) => j !== i)); setActive(a => Math.max(0, a - (i <= a ? 1 : 0))); }}>×</button>
                </div>
              );
            })}
          </div>
        )}

        {!editing && !isNote && (
          <div className="import-quick">
            <button type="button" className="btn sm" disabled={!!busyMsg || saving} onClick={() => void pasteClipboard()}>
              📋 Paste clipboard
            </button>
            <form className="gdoc-form" onSubmit={e => void importGoogleDoc(e)}>
              <input
                type="url"
                inputMode="url"
                value={gdocUrl}
                onChange={e => setGdocUrl(e.target.value)}
                placeholder="Or paste Google Docs link (“Anyone with the link”)"
                aria-label="Google Docs link"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                disabled={!!busyMsg || saving}
              />
              <button type="submit" className="btn sm" disabled={!gdocUrl.trim() || !!busyMsg || saving}>Import</button>
            </form>
            {busyMsg && <span className="small muted" role="status">{busyMsg}</span>}
          </div>
        )}

        <div className="import-grid">
          <div
            className={'pane input-pane' + (dragging ? ' dragging' : '')}
            onDragOver={e => { e.preventDefault(); setDragging(true); }}
            onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false); }}
            onDrop={e => { e.preventDefault(); setDragging(false); if (e.dataTransfer.files.length) void addFiles(e.dataTransfer.files); }}
          >
            <textarea
              value={draft.text}
              spellCheck={false}
              placeholder={isNote ? 'Type or paste your note here: an announcement, a prayer, the order of service…'+String.fromCharCode(10)+'The first line becomes the title.' : 'Paste a song sheet here — chords on one line, lyrics underneath.\nOr choose .txt / .pro / .docx / .rtf / .pdf files.\n\nSeparate several songs with a line of ---'}
              onChange={e => update({ text: e.target.value })}
              onSelect={e => { caret.current = e.currentTarget.selectionStart; }}
              onPaste={e => {
                const plain = e.clipboardData.getData('text/plain');
                const html = e.clipboardData.getData('text/html');
                const best = pickBestPaste(plain, html);
                if (!draft.text.trim() && onPasteText(best)) { e.preventDefault(); return; }
                // Use the richer HTML-extracted text when it preserved chord spacing or line breaks plain text lost.
                if (best !== plain && html) {
                  e.preventDefault();
                  const el = e.currentTarget;
                  const s = el.selectionStart ?? draft.text.length;
                  const end = el.selectionEnd ?? s;
                  const next = draft.text.slice(0, s) + best + draft.text.slice(end);
                  update({ text: next });
                }
              }}
            />
            <div className="input-foot">
              {!draft.text && !editing && !isNote && <button className="link" onClick={() => update({ text: SAMPLE })}>Try a sample</button>}
              {!isNote && <button className="link" onClick={addGrid}>＋ Add instrumental section (bars)</button>}
              {!isNote && result.format === 'chords-over-lyrics' && draft.text.trim() && (
                <button className="link" onClick={() => update({ text: songToChordPro(song), title: undefined, key: undefined })}>
                  Convert text to ChordPro
                </button>
              )}
              {!isNote && result.format === 'chords-over-lyrics' && draft.text.trim() && (
                <label className="check-row small" title="Use this when you only pasted words. Nothing is read as a chord; you add chords on the song page afterwards.">
                  <input type="checkbox" checked={!!draft.lyricsOnly} onChange={e => update({ lyricsOnly: e.target.checked })} /> Plain lyrics (add chords later)
                </label>
              )}
              <span className="muted">{draft.text.trim() ? (result.format === 'chordpro' ? 'Read as ChordPro' : 'Read as chords-over-lyrics') : ''}</span>
            </div>
          </div>

          <div className="pane preview-pane">
            <div className="fields">
              <label>Title<input value={song.title} onChange={e => update({ title: e.target.value })} /></label>
              {!isNote && <label>Key
                <select value={song.key ?? ''} onChange={e => update({ key: e.target.value || undefined })}>
                  <option value="">—</option>
                  {song.key && !ALL_KEYS_MAJOR.includes(song.key) && !ALL_KEYS_MINOR.includes(song.key) && <option value={song.key}>{song.key}</option>}
                  <optgroup label="Major">{ALL_KEYS_MAJOR.map(k => <option key={k} value={k}>{k}</option>)}</optgroup>
                  <optgroup label="Minor">{ALL_KEYS_MINOR.map(k => <option key={k} value={k}>{k}</option>)}</optgroup>
                </select>
              </label>}
            </div>
            {!isNote && draft.text.trim() && result.format === 'chords-over-lyrics' && !chordCount(song) && (
              <p className="small muted">No chords found, so this will be added as lyrics. Afterwards open <b>✎ Edit chords</b> and tap above a word to put a chord over it.</p>
            )}
            {result.warnings.length > 0 && (
              <ul className="warnings">{result.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
            )}
            {draft.text.trim() ? (
              <>
                <div className="preview-sheet"><SongSheet song={song} compactHeader onOpenGrid={result.format === 'chordpro' ? openGrid : undefined} /></div>
                {result.format === 'chords-over-lyrics' && (
                  <details className="readout">
                    <summary>How each line was read</summary>
                    <ol>
                      {result.notes.filter(n => n.kind !== 'empty').map(n => (
                        <li key={n.line} className={'k-' + n.kind + (n.warning ? ' flag' : '')}>
                          <span className="tag">{n.kind}</span><code>{n.text}</code>
                        </li>
                      ))}
                    </ol>
                  </details>
                )}
              </>
            ) : (
              <div className="empty-preview">Preview appears here</div>
            )}
          </div>
        </div>

        {gridEdit && (
          <GridEditor
            initial={gridEdit.grid} isNew={gridEdit.n === null}
            onCancel={() => setGridEdit(null)}
            onDelete={gridEdit.n === null ? undefined : () => { update({ text: replaceGridBlock(gridEdit.text, gridEdit.n!, null) }); setGridEdit(null); }}
            onSave={g => {
              update({ text: gridEdit.n === null ? insertGridBlock(gridEdit.text, gridEdit.at, g) : replaceGridBlock(gridEdit.text, gridEdit.n, g) });
              setGridEdit(null);
            }}
          />
        )}
        <div className="modal-foot">
          {saveErr && <span className="small error grow" role="alert">{saveErr}</span>}
          <button className="btn ghost" onClick={requestClose} disabled={saving}>Cancel</button>
          <button className="btn primary" disabled={!hasText || saving} onClick={save}>
            {saving ? 'Saving…' : editing ? 'Save changes' : isNote ? 'Add note' : drafts.filter(d => d.text.trim()).length > 1 ? `Add ${drafts.filter(d => d.text.trim()).length} songs` : 'Add to setlist'}
          </button>
        </div>
      </div>
    </div>
  );
}
