// Public-domain hymns with simple chord arrangements, used to seed the demo session.
import type { Op } from '../shared/room';

const AMAZING = `{title: Amazing Grace}
{artist: John Newton (1779)}
{key: G}
{tempo: 72}
{time: 3/4}

{start_of_verse: Verse 1}
[G]Amazing [G7]grace, how [C]sweet the [G]sound
That [G]saved a [Em]wretch like [D]me
I [G]once was [G7]lost, but [C]now am [G]found
Was [Em]blind, but [D]now I [G]see
{end_of_verse}

{start_of_verse: Verse 2}
'Twas [G]grace that [G7]taught my [C]heart to [G]fear
And [G]grace my [Em]fears re[D]lieved
How [G]precious [G7]did that [C]grace ap[G]pear
The [Em]hour I [D]first be[G]lieved
{end_of_verse}

{start_of_verse: Verse 3}
Through [G]many [G7]dangers, [C]toils and [G]snares
I [G]have al[Em]ready [D]come
'Tis [G]grace hath [G7]brought me [C]safe thus [G]far
And [Em]grace will [D]lead me [G]home
{end_of_verse}
`;

const VISION = `{title: Be Thou My Vision}
{artist: Irish trad., tr. Mary Byrne / Eleanor Hull}
{key: D}
{time: 3/4}

{start_of_verse: Intro}
[D] [G] [A] [D]
{end_of_verse}

{start_of_verse: Verse 1}
[D]Be Thou my [G]Vision, O [D]Lord of my [A]heart
[D]Naught be all [G]else to me, [Bm]save that Thou [A]art
[G]Thou my best [A]thought, by [D]day or by [G]night
[D]Waking or [G]sleeping, Thy [A]presence my [D]light
{end_of_verse}

{start_of_verse: Verse 2}
[D]Be Thou my [G]Wisdom, and [D]Thou my true [A]Word
[D]I ever [G]with Thee and [Bm]Thou with me, [A]Lord
[G]Thou my great [A]Father, [D]I Thy true [G]son
[D]Thou in me [G]dwelling, and [A]I with Thee [D]one
{end_of_verse}
`;

const HOLY = `{title: Holy, Holy, Holy}
{artist: Reginald Heber (1826)}
{key: Eb}
{time: 4/4}

{start_of_verse: Verse 1}
[Eb]Holy, holy, [Cm]holy! [Bb/D]Lord God Al[Eb]mighty!
[Eb]Early in the [Ab]morning our [F7]song shall rise to [Bb]Thee
[Eb]Holy, holy, [Cm]holy, [Ab]merciful and [Eb]mighty!
[Ab]God in three [Eb]Persons, [Cm]bless[Bb7]ed Trini[Eb]ty!
{end_of_verse}
`;

// Words written for this demo (Chinese lyrics, a bar-grid intro and long lines that must wrap on a phone).
const MORNING = `{title: 晨光之歌 Morning Light}
{artist: ChordRoom demo}
{key: C}
{tempo: 76}
{time: 4/4}

{start_of_grid: Intro}
{x_grid: intro 4/4}
| C . G/B . | Am . F . | C . G . | F . G . |
{end_of_grid}

{start_of_verse: 主歌 Verse}
[C]清晨的光照[G]亮了山岗，[Am]微风轻轻吹[F]过我的心房
[C]我要歌唱[G]赞美你的[Am]名，[F]你的恩典[G]每天都是[C]新
[C]无论走过[G/B]高山或是[Am]低谷，[Dm]你的应许[G]永远不改[C]变
{end_of_verse}

{start_of_chorus: 副歌 Chorus}
[F]哈利路[G]亚，[Em]哈利路[Am]亚
[F]一切荣耀[G]都归给[C]你
[F]我心欢[G]唱，[Em]我心欢[Am]唱
[Dm]直到永[G]远，赞美[C]你
{end_of_chorus}

{start_of_grid: Outro}
{x_grid: outro 4/4}
|: F . G . | Em . Am . :|
| Dm . G . | C . . . |
{end_of_grid}
`;

export const DEMO_SEED: Op[] = [
  { t: 'addSong', item: { id: 'demo1', title: 'Amazing Grace', chordpro: AMAZING, originalKey: 'G', officialKey: 'G' } },
  { t: 'addSong', item: { id: 'demo2', title: 'Be Thou My Vision', chordpro: VISION, originalKey: 'D', officialKey: 'E', note: 'Leader note: soft piano intro, full band from verse 2.' } },
  { t: 'addSong', item: { id: 'demo3', title: 'Holy, Holy, Holy', chordpro: HOLY, originalKey: 'Eb', officialKey: 'Eb' } },
  { t: 'addSong', item: { id: 'demo4', title: '晨光之歌 Morning Light', chordpro: MORNING, originalKey: 'C', officialKey: 'C' } },
];
