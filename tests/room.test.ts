import { describe, expect, it } from 'vitest';
import { applyOp, cleanFocus, cleanOwnerName, newRoomState, randomId, MAX_ROOM_BYTES, MAX_SONG_CHARS, type Op, type SetlistItem } from '../src/shared/room';

const item = (id: string, extra: Partial<SetlistItem> = {}): SetlistItem => ({ id, chordpro: '{title: T}\n[G]Hi', title: 'T', ...extra });
const room = () => newRoomState('abcdefghijklmnop', 'Sunday', '2026-12-13');
const bad = (s: ReturnType<typeof room>, op: unknown) => expect(() => applyOp(s, op as Op)).toThrow();

describe('applyOp validation', () => {
  it('accepts a normal song and keeps only known fields', () => {
    const s = applyOp(room(), { t: 'addSong', item: { ...item('a1'), evil: 'x', lastActivity: 1 } as any });
    expect(Object.keys(s.setlist[0]).sort()).toEqual(['chordpro', 'id', 'title']);
    expect(s.currentId).toBe('a1');
  });
  it('rejects non-string text, bad ids and duplicate ids', () => {
    const s = room();
    bad(s, { t: 'addSong', item: { ...item('a1'), chordpro: { length: 1 } } });
    bad(s, { t: 'addSong', item: { ...item('a1'), title: { x: 1 } } });
    bad(s, { t: 'addSong', item: item('A B!') });
    bad(s, { t: 'addSong', item: item('x'.repeat(40)) });
    bad(s, { t: 'addSong' });
    const one = applyOp(s, { t: 'addSong', item: item('a1') });
    bad(one, { t: 'addSong', item: item('a1') });
  });
  it('enforces per-field limits, also on updates', () => {
    const s = applyOp(room(), { t: 'addSong', item: item('a1') });
    bad(s, { t: 'updateSong', id: 'a1', patch: { note: 'n'.repeat(2001) } });
    bad(s, { t: 'updateSong', id: 'a1', patch: { title: 't'.repeat(201) } });
    bad(s, { t: 'updateSong', id: 'a1', patch: { chordpro: 'x'.repeat(MAX_SONG_CHARS + 1) } });
    bad(s, { t: 'updateSong', id: 'a1', patch: { chordpro: 5 } });
    bad(s, { t: 'updateSong', id: 'a1', patch: { originalKey: 'G'.repeat(13) } });
    const u = applyOp(s, { t: 'updateSong', id: 'a1', patch: { title: 'New', id: 'zzz' } as any });
    expect(u.setlist[0].id).toBe('a1');
    expect(u.setlist[0].title).toBe('New');
  });
  it('keeps the whole room under budget', () => {
    let s = room();
    let hit = false;
    for (let i = 0; i < 40 && !hit; i++) {
      try { s = applyOp(s, { t: 'addSong', item: item('s' + i, { chordpro: 'x'.repeat(19_000), source: 'y'.repeat(19_000) }) }); } catch (e) { hit = /full/.test((e as Error).message); }
    }
    expect(hit).toBe(true);
    expect(new TextEncoder().encode(JSON.stringify(s)).byteLength).toBeLessThanOrEqual(MAX_ROOM_BYTES);
    // removing is always allowed
    expect(() => applyOp(s, { t: 'removeSong', id: s.setlist[0].id })).not.toThrow();
  });
  it('enforces the UTF-8 byte budget for 3-byte CJK text', () => {
    let s = room();
    let hit = false;
    for (let i = 0; i < 40 && !hit; i++) {
      try { s = applyOp(s, { t: 'addSong', item: item('c' + i, { chordpro: '愛'.repeat(19_000), source: '歌'.repeat(19_000) }) }); } catch (e) { hit = /full/.test((e as Error).message); }
    }
    expect(hit).toBe(true);
    expect(s.setlist.length).toBeLessThan(20);
    expect(new TextEncoder().encode(JSON.stringify(s)).byteLength).toBeLessThanOrEqual(MAX_ROOM_BYTES);
    expect(() => applyOp(s, { t: 'removeSong', id: s.setlist[0].id })).not.toThrow();
  });
  it('validates move, setCurrent, rename and unknown ops', () => {
    const s = applyOp(applyOp(room(), { t: 'addSong', item: item('a1') }), { t: 'addSong', item: item('b2') });
    bad(s, { t: 'move', id: 'a1', to: 'x' });
    bad(s, { t: 'move', id: 'a1', to: 1.5 });
    bad(s, { t: 'setCurrent', id: { a: 1 } });
    bad(s, { t: 'nope' });
    bad(s, null);
    expect(applyOp(s, { t: 'move', id: 'a1', to: 1 }).setlist[1].id).toBe('a1');
    const r = applyOp(s, { t: 'rename', name: 'N'.repeat(500), date: { x: 1 } as any });
    expect(r.name).toHaveLength(120);
    expect(r.date).toBeUndefined();
    expect(applyOp(s, { t: 'rename', name: 'New', date: '2026-01-02' }).date).toBe('2026-01-02');
  });
  it('new rooms clean their name and date and default to unlisted', () => {
    const r = newRoomState('x', '  Hi  ', '{"x":1}' as any);
    expect(r.date).toBeUndefined();
    expect(r.listed).toBeFalsy();
    expect(newRoomState('x', 5 as any).name).toBe('Session');
  });
  it('toggles listed flag via setListed and rejects non-booleans', () => {
    const s = room();
    const on = applyOp(s, { t: 'setListed', listed: true });
    expect(on.listed).toBe(true);
    expect(on.version).toBe(s.version + 1);
    const off = applyOp(on, { t: 'setListed', listed: false });
    expect(off.listed).toBe(false);
    bad(s, { t: 'setListed', listed: 'true' });
    bad(s, { t: 'setListed' });
  });
  it('cleanOwnerName trims, strips control chars, caps length, and clears empty', () => {
    expect(cleanOwnerName('  Oscar\u0000\n  ')).toBe('Oscar');
    expect(cleanOwnerName('a'.repeat(60))).toHaveLength(40);
    expect(cleanOwnerName('   ')).toBeUndefined();
    expect(cleanOwnerName(123)).toBeUndefined();
  });
  it('updates and clears ownerName via setOwner', () => {
    const s = room();
    const withOwner = applyOp(s, { t: 'setOwner', ownerName: '  Alvin  ' });
    expect(withOwner.ownerName).toBe('Alvin');
    expect(withOwner.version).toBe(s.version + 1);
    const cleared = applyOp(withOwner, { t: 'setOwner', ownerName: '   ' });
    expect(cleared.ownerName).toBeUndefined();
  });
  it('cleanFocus validates ephemeral editing focus payloads', () => {
    expect(cleanFocus({ songId: 'abc123', line: 4, kind: 'chord' })).toEqual({ songId: 'abc123', line: 4, kind: 'chord' });
    expect(cleanFocus({ songId: 'abc123', line: -1, kind: 'bad' })).toEqual({ songId: 'abc123' });
    expect(cleanFocus({ songId: 'BAD ID!' })).toBeNull();
    expect(cleanFocus(null)).toBeNull();
  });
  it('randomId uses the whole alphabet evenly enough and the right length', () => {
    expect(randomId(12)).toMatch(/^[a-km-z2-9]{12}$/);
    const seen = new Set(randomId(2000).split(''));
    expect(seen.size).toBe(32);
  });
});

import { checkPasscode, normPasscode } from '../src/shared/room';
describe('editor passcode', () => {
  it('accepts 5+ letters/digits and ignores case, spaces and dashes', () => {
    expect(checkPasscode('Ab-3 k9')).toBe('ab3k9');
    expect(normPasscode('  X Y-Z ')).toBe('xyz');
  });
  it('refuses short or odd passcodes, but leaves how easy to guess up to the owner', () => {
    expect(() => checkPasscode('abc4')).toThrow(/at least 5/);
    expect(() => checkPasscode('ab c!d')).toThrow(/letters and numbers/);
    expect(checkPasscode('12345')).toBe('12345');
    expect(checkPasscode('aaaaa')).toBe('aaaaa');
    expect(() => checkPasscode('x'.repeat(40))).toThrow(/at most/);
  });
});

describe('notes and lead mode', () => {
  it('stores a note page and rejects a bad kind', () => {
    let s = newRoomState('abc123', 'S');
    s = applyOp(s, { t: 'addSong', item: { id: 'n1', title: 'Welcome', chordpro: '{title: Welcome}\nHello', kind: 'note' } });
    expect(s.setlist[0].kind).toBe('note');
    expect(() => applyOp(s, { t: 'updateSong', id: 'n1', patch: { kind: 'x' as never } })).toThrow();
  });
});
