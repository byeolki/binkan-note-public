import { describe, expect, it } from 'vitest';
import { surfaceLabelKo, surfaceLabelsKo } from '../../src/analysis/data/surface-labels.ts';

describe('surfaceLabelKo', () => {
  it('names the six current surfaces in Korean', () => {
    const ids = [
      'openai/gpt-6-luna',
      'serpapi/naver-ai-overview',
      'anthropic/claude-haiku-5.5',
      'google/gemini-3.5-flash-lite',
      'serpapi/google-ai-overview',
      'serpapi/naver-ai-mode',
    ];
    expect(ids.map((id) => surfaceLabelKo(id, id))).toEqual([
      'ChatGPT',
      '네이버 AI 브리핑',
      'Claude',
      'Gemini',
      '구글 AI 개요',
      '네이버 AI탭',
    ]);
  });

  it('maps the old Gemini id and a future API model id by vendor', () => {
    expect(surfaceLabelKo('google/gemini-3.6-flash', 'x')).toBe('Gemini');
    expect(surfaceLabelKo('openai/gpt-7', 'GPT-7')).toBe('ChatGPT');
  });

  it('falls back to the given name for an unknown surface', () => {
    expect(surfaceLabelKo('serpapi/bing-copilot', 'Copilot')).toBe('Copilot');
    expect(surfaceLabelKo('plain', 'Plain')).toBe('Plain');
  });
});

describe('surfaceLabelsKo', () => {
  it('uses a vendor label only when no other surface has it', () => {
    expect(
      surfaceLabelsKo([
        { id: 'openai/gpt-7', name: 'GPT-7' },
        { id: 'serpapi/google-ai-overview', name: 'Google AI Overview' },
      ]),
    ).toEqual(['ChatGPT', '구글 AI 개요']);
  });

  it('keeps the /models names of two unknown models from one vendor', () => {
    expect(
      surfaceLabelsKo([
        { id: 'google/gemini-4-pro', name: 'Gemini 4 Pro' },
        { id: 'google/gemini-4-flash', name: 'Gemini 4 Flash' },
      ]),
    ).toEqual(['Gemini 4 Pro', 'Gemini 4 Flash']);
  });

  it('keeps the /models name when a table entry already holds the vendor label', () => {
    expect(
      surfaceLabelsKo([
        { id: 'google/gemini-3.5-flash-lite', name: 'Gemini 3.5 Flash Lite' },
        { id: 'google/gemini-4-pro', name: 'Gemini 4 Pro' },
      ]),
    ).toEqual(['Gemini', 'Gemini 4 Pro']);
  });
});
