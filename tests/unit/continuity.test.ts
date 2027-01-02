import { describe, expect, it } from 'vitest';
import {
  UnknownMethodologyError,
  buildSurfaceAliasMap,
  continuityNotes,
  methodologyEra,
  resolveSurface,
} from '../../src/analysis/continuity.ts';

const CURRENT = [
  'openai/gpt-6-luna',
  'serpapi/naver-ai-overview',
  'anthropic/claude-haiku-5.5',
  'google/gemini-3.5-flash-lite',
  'serpapi/google-ai-overview',
  'serpapi/naver-ai-mode',
];
const OLD_GEMINI = 'google/gemini-3.6-flash';
const RETIRED = ['serpapi/bing-copilot', 'serpapi/google-ai-mode'];

function seen(): Record<string, string[]> {
  const others = CURRENT.filter((id) => !id.startsWith('google/'));
  return {
    '2026-11-01': [...others, ...RETIRED, OLD_GEMINI],
    '2026-11-08': [...others, ...RETIRED, OLD_GEMINI],
    '2026-11-15': [...others, ...RETIRED, 'google/gemini-3.5-flash-lite'],
    '2026-11-29': [...others, ...RETIRED, 'google/gemini-3.5-flash-lite'],
    '2026-12-06': CURRENT,
    '2026-12-13': CURRENT,
  };
}

const VERSIONS: Record<string, string> = {
  '2026-10-25': '4.0',
  '2026-11-01': '4.2',
  '2026-11-08': '4.2',
  '2026-11-15': '4.3',
  '2026-11-22': '4.3',
  '2026-11-29': '4.3',
  '2026-12-06': '7.0',
  '2026-12-13': '7.1',
  '2026-12-20': '7.2',
  '2026-12-27': '7.3',
  '2027-01-03': '7.4',
};

describe('surface-alias map', () => {
  const map = buildSurfaceAliasMap(CURRENT, seen());

  it('maps the old Gemini model id onto the current Gemini surface across 11-15', () => {
    expect(map.aliases).toEqual({ [OLD_GEMINI]: 'google/gemini-3.5-flash-lite' });
    expect(resolveSurface(map, OLD_GEMINI)).toBe('google/gemini-3.5-flash-lite');
    expect(map.modelChangeWeeks).toEqual(['2026-11-15']);
  });

  it('drops retired surfaces that answered beside every current one', () => {
    for (const id of RETIRED) expect(resolveSurface(map, id)).toBeNull();
  });

  it('keeps current ids as they are', () => {
    expect(resolveSurface(map, 'openai/gpt-6-luna')).toBe('openai/gpt-6-luna');
  });

  it('maps the real model_ids of the stored weeks 10-25, 11-15 and 12-13', () => {
    const shared = [
      'anthropic/claude-haiku-5.5',
      'openai/gpt-6-luna',
      'serpapi/google-ai-overview',
      'serpapi/naver-ai-mode',
      'serpapi/naver-ai-overview',
    ];
    const real = buildSurfaceAliasMap(CURRENT, {
      '2026-10-25': [...shared, OLD_GEMINI, ...RETIRED],
      '2026-11-15': [...shared, 'google/gemini-3.5-flash-lite', ...RETIRED],
      '2026-12-13': [...shared, 'google/gemini-3.5-flash-lite'],
    });
    expect(real.aliases).toEqual({ [OLD_GEMINI]: 'google/gemini-3.5-flash-lite' });
    expect(real.modelChangeWeeks).toEqual(['2026-11-15']);
  });

  it('refuses two retired ids landing on one current surface', () => {
    // A partial view where 네이버 AI탭 seems to start on 12-06, right after Copilot and AI Mode end.
    const others = CURRENT.filter((id) => id !== 'serpapi/naver-ai-mode');
    expect(() =>
      buildSurfaceAliasMap(CURRENT, {
        '2026-11-29': [...others, ...RETIRED],
        '2026-12-06': CURRENT,
      }),
    ).toThrow(/would all alias to serpapi\/naver-ai-mode/);
  });

  it('drops an old id whose last week is not the week before the current id starts', () => {
    const gap = buildSurfaceAliasMap(['v/new', 'w/x'], {
      '2026-11-01': ['v/old', 'w/x'],
      '2026-11-08': ['w/x'],
      '2026-11-15': ['v/new', 'w/x'],
    });
    expect(gap.aliases).toEqual({});
    expect(resolveSurface(gap, 'v/old')).toBeNull();
  });

  it('ignores a stored week with no responses when finding the handover week', () => {
    const shared = CURRENT.filter((id) => !id.startsWith('google/'));
    const withEmpty = buildSurfaceAliasMap(CURRENT, {
      '2026-10-25': [...shared, OLD_GEMINI],
      '2026-11-01': [],
      '2026-11-08': [],
      '2026-11-15': [...shared, 'google/gemini-3.5-flash-lite'],
    });
    expect(withEmpty.aliases).toEqual({ [OLD_GEMINI]: 'google/gemini-3.5-flash-lite' });
    expect(withEmpty.modelChangeWeeks).toEqual(['2026-11-15']);
  });

  it('refuses an old id that fits two current surfaces', () => {
    expect(() =>
      buildSurfaceAliasMap(['v/a', 'v/b'], {
        '2026-11-01': ['v/old'],
        '2026-11-08': ['v/a', 'v/b'],
      }),
    ).toThrow(/could be an earlier model/);
  });
});

describe('continuity table', () => {
  const surfaces = buildSurfaceAliasMap(CURRENT, seen());

  it('accepts every kept version', () => {
    expect(['4.0', '4.2', '4.3', '7.0', '7.1', '7.2', '7.3', '7.4'].map(methodologyEra)).toEqual([
      '4.x',
      '4.x',
      '4.x',
      '7.0',
      '7.1',
      '7.2',
      '7.3',
      '7.4',
    ]);
  });

  it('fails on an unknown version', () => {
    expect(() => methodologyEra('5.0')).toThrow(UnknownMethodologyError);
    expect(() => continuityNotes(['2026-12-13'], { '2026-12-13': '8.0' }, surfaces)).toThrow(
      UnknownMethodologyError,
    );
    expect(() => continuityNotes(['2026-12-13'], {}, surfaces)).toThrow(UnknownMethodologyError);
  });

  it('notes the panel change and the entity merge for a window across 12-06 and 12-13', () => {
    const window = ['2026-11-22', '2026-11-29', '2026-12-06', '2026-12-13'];
    expect(continuityNotes(window, VERSIONS, surfaces)).toEqual(['panel_change', 'entity_merge']);
  });

  it('notes only the merge for a window that starts at 12-06', () => {
    const window = ['2026-12-06', '2026-12-13', '2026-12-20', '2026-12-27'];
    expect(continuityNotes(window, VERSIONS, surfaces)).toEqual(['entity_merge']);
  });

  it('adds no note for the 7.2 and 7.3 weeks', () => {
    const window = ['2026-12-13', '2026-12-20', '2026-12-27'];
    expect(continuityNotes(window, VERSIONS, surfaces)).toEqual([]);
  });

  it('adds no note for a window across the 7.4 start on 2027-01-03', () => {
    const window = ['2026-12-20', '2026-12-27', '2027-01-03'];
    expect(continuityNotes(window, VERSIONS, surfaces)).toEqual([]);
  });

  it('keeps the panel change and the entity merge for the eight weeks ending 2027-01-03', () => {
    const window = [
      '2026-11-15',
      '2026-11-22',
      '2026-11-29',
      '2026-12-06',
      '2026-12-13',
      '2026-12-20',
      '2026-12-27',
      '2027-01-03',
    ];
    expect(continuityNotes(window, VERSIONS, surfaces)).toEqual(['panel_change', 'entity_merge']);
  });

  it('notes the Gemini model change for a window across 11-15', () => {
    const window = ['2026-10-25', '2026-11-01', '2026-11-08', '2026-11-15'];
    expect(continuityNotes(window, VERSIONS, surfaces)).toEqual(['surface_model_change']);
  });
});
