import { useMemo, useRef, useState } from 'react';
import { ALL_KEYS_MAJOR, ALL_KEYS_MINOR, asTimeSig, importSongText, insertGridBlock, isMinorKey, newGrid, replaceGridBlock, songToChordPro, splitSongs, type GridSection, type ImportResult } from '../engine';
import type { SetlistItem } from '../shared/room';
import { GridEditor } from './GridEditor';
import { SongSheet } from './SongSheet';
import { uid } from './util';

interface Draft { id: string; source: string; text: string; title?: string; key?: string; lyricsOnly?: boolean }

const ACCEPT = '.txt,.pro,.cho,.chopro,.chordpro,.crd,text/plain';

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
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveErr, setSaveErr] = useState('');
  const draft = drafts[Math.min(active, drafts.length - 1)];

  const results: ImportResult[] = useMemo(() => drafts.map(d => importSongText(d.text, d.source.includes('.') ? d.source : undefined, { lyricsOnly: d.lyricsOnly || isNote })), [drafts, isNote]);
  const result = results[Math.min(active, drafts.length - 1)];

  const finalSong = (d: Draft, r: ImportResult) => ({ ...r.song, title: d.title ?? r.song.title, key: isNote ? undefined : d.key ?? r.song.key });

  const update = (patch: Partial<Draft>) => setDrafts(ds => ds.map((d, i) => (i === active ? { ...d, ...patch } : d)));

  async function addFiles(files: FileList | File[]) {
    const all = Array.from(files);
    const list = all.filter(f => f.size < 200_000);
    const skipped = all.filter(f => f.size >= 200_000).map(f => f.name);
    setSaveErr(skipped.length ? `Skipped (over 200 KB): ${skipped.join(', ')}` : '');
    const loaded: Draft[] = [];
    for (const f of list) {
      const text = await f.text();
      for (const part of splitSongs(text)) loaded.push({ id: uid(), source: f.name, text: part });
    }
    if (!loaded.length) return;
    setDrafts(ds => {
      const keep = ds.filter(d => d.text.trim());
      setActive(keep.length);
      return [...keep, ...loaded];
    });
  }

  function onPasteText(text: string) {
    const parts = splitSongs(text);
    if (parts.length > 1 && !editing) {
      setDrafts(ds => {
        const keep = ds.filter((d, i) => i !== active && d.text.trim());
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
        setSaving(false);
        setSaveErr(`“${song.title || 'Untitled'}” was not saved: ${(e as Error).message}`);
        return;
      }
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
  const keyOptions = isMinorKey(song.key) ? ALL_KEYS_MINOR : ALL_KEYS_MAJOR;
  const hasText = drafts.some(d => d.text.trim());

  return (
    <div className="modal-back" onMouseDown={e => e.target === e.currentTarget && onClose()}>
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
              <input ref={fileRef} type="file" multiple accept={ACCEPT} hidden onChange={e => e.target.files && addFiles(e.target.files)} />
            </div>
          )}
          <button className="btn icon" aria-label="Close" onClick={onClose}>✕</button>
        </div>

        {drafts.length > 1 && (
          <div className="tabs">
            {drafts.map((d, i) => (
              <button key={d.id} className={'tab' + (i === active ? ' on' : '')} onClick={() => setActive(i)}>
                {finalSong(d, results[i]).title || 'Untitled'}
                {results[i].warnings.length > 0 && <span className="dot warn" />}
                <span className="x" onClick={e => { e.stopPropagation(); setDrafts(ds => ds.filter((_, j) => j !== i)); setActive(a => Math.max(0, a - (i <= a ? 1 : 0))); }}>×</span>
              </button>
            ))}
          </div>
        )}

        <div className="import-grid">
          <div
            className={'pane input-pane' + (dragging ? ' dragging' : '')}
            onDragOver={e => { e.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={e => { e.preventDefault(); setDragging(false); if (e.dataTransfer.files.length) addFiles(e.dataTransfer.files); }}
          >
            <textarea
              value={draft.text}
              spellCheck={false}
              placeholder={isNote ? 'Type or paste your note here: an announcement, a prayer, the order of service…'+String.fromCharCode(10)+'The first line becomes the title.' : 'Paste a song sheet here — chords on one line, lyrics underneath.\nOr drop .txt / .pro / .cho files.\n\nSeparate several songs with a line of ---'}
              onChange={e => update({ text: e.target.value })}
              onSelect={e => { caret.current = e.currentTarget.selectionStart; }}
              onPaste={e => { const t = e.clipboardData.getData('text'); if (!draft.text.trim() && onPasteText(t)) e.preventDefault(); }}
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
                  {[...new Set([...(song.key ? [song.key] : []), ...keyOptions])].map(k => <option key={k}>{k}</option>)}
                </select>
              </label>}
            </div>
            {!isNote && draft.text.trim() && result.format === 'chords-over-lyrics' && !chordCount(song) && (
              <p className="small muted">No chords found, so this will be added as lyrics. Afterwards open <b>✎ Edit chords</b> and tap a word to put a chord over it.</p>
            )}
            {result.warnings.length > 0 && (
              <ul className="warnings">{result.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
            )}
            {draft.text.trim() ? (
              <>
                {notice && <div className="small muted">{notice}</div>}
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
            initial={gridEdit.grid} keyName={song.key} isNew={gridEdit.n === null}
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
          <button className="btn ghost" onClick={onClose} disabled={saving}>Cancel</button>
          <button className="btn primary" disabled={!hasText || saving} onClick={save}>
            {saving ? 'Saving…' : editing ? 'Save changes' : isNote ? 'Add note' : drafts.filter(d => d.text.trim()).length > 1 ? `Add ${drafts.filter(d => d.text.trim()).length} songs` : 'Add to setlist'}
          </button>
        </div>
      </div>
    </div>
  );
}
