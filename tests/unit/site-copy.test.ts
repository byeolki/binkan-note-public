import { describe, expect, it } from 'vitest';
import {
  editionResponsesLine,
  isWebUrl,
  readableUrl,
  withObject,
  withSubject,
  withTopic,
} from '../../src/components/copy.ts';

describe('readable url', () => {
  it('decodes percent-encoded Korean paths for display', () => {
    expect(readableUrl('https://bluehournews.com/news/%EC%BD%94%EC%9B%8C%ED%82%B9')).toBe(
      'https://bluehournews.com/news/코워킹',
    );
  });

  it('keeps reserved characters encoded so the shown address stays the same address', () => {
    expect(readableUrl('https://a.example/q?x=%26y%3D1')).toBe('https://a.example/q?x=%26y%3D1');
  });

  it('falls back to the raw string when the encoding is malformed', () => {
    expect(readableUrl('https://a.example/%E0%A4%A')).toBe('https://a.example/%E0%A4%A');
  });

  it('leaves plain addresses unchanged', () => {
    expect(readableUrl('https://a.example/path')).toBe('https://a.example/path');
  });

  it('keeps a right-to-left override encoded so the text cannot read backwards', () => {
    expect(readableUrl('https://a.example/%E2%80%AEfdp.exe')).toBe(
      'https://a.example/%E2%80%AEfdp.exe',
    );
  });

  it('keeps a line feed encoded', () => {
    expect(readableUrl('https://a.example/a%0Ab')).toBe('https://a.example/a%0Ab');
  });

  it('encodes a raw right-to-left override when a stray percent sign breaks decoding', () => {
    expect(readableUrl('https://a.example/\u202Efdp.exe?q=100%')).toBe(
      'https://a.example/%E2%80%AEfdp.exe?q=100%',
    );
  });

  it('keeps zero-width and line separator characters encoded next to decoded text', () => {
    expect(readableUrl('https://a.example/%EC%BD%94%E2%80%8B%E2%80%A8')).toBe(
      'https://a.example/코%E2%80%8B%E2%80%A8',
    );
  });
});

describe('web url check for cited links', () => {
  it('accepts http and https addresses', () => {
    expect(isWebUrl('https://a.example/path')).toBe(true);
    expect(isWebUrl('http://a.example/')).toBe(true);
    expect(isWebUrl('HTTPS://A.EXAMPLE/')).toBe(true);
  });

  it('rejects script and data schemes in any spelling', () => {
    expect(isWebUrl('javascript:alert(1)')).toBe(false);
    expect(isWebUrl('JavaScript:alert(1)')).toBe(false);
    expect(isWebUrl(' javascript:alert(1)')).toBe(false);
    expect(isWebUrl('java\tscript:alert(1)')).toBe(false);
    expect(isWebUrl('data:text/html,<script>alert(1)</script>')).toBe(false);
  });

  it('rejects addresses without a scheme', () => {
    expect(isWebUrl('a.example/path')).toBe(false);
    expect(isWebUrl('//a.example/path')).toBe(false);
  });
});

describe('particles after a name', () => {
  it.each([
    ['구름다방', '구름다방을', '구름다방은', '구름다방이'],
    ['모퉁이커피', '모퉁이커피를', '모퉁이커피는', '모퉁이커피가'],
    ['네이버 AI탭', '네이버 AI탭을', '네이버 AI탭은', '네이버 AI탭이'],
  ])('keeps Hangul endings as they read: %s', (word, object, topic, subject) => {
    expect(withObject(word)).toBe(object);
    expect(withTopic(word)).toBe(topic);
    expect(withSubject(word)).toBe(subject);
  });

  it.each([
    ['TVING', 'TVING을', 'TVING은'],
    ['클래스101', '클래스101을', '클래스101은'],
    ['부킹닷컴 (Booking.com)', '부킹닷컴 (Booking.com)을', '부킹닷컴 (Booking.com)은'],
  ])(
    'reads a Latin, digit or bracketed ending by its Korean reading: %s',
    (word, object, topic) => {
      expect(withObject(word)).toBe(object);
      expect(withTopic(word)).toBe(topic);
    },
  );

  it.each([
    ['Claude', 'Claude를'],
    ['ChatGPT', 'ChatGPT를'],
    ['YBM (인강)', 'YBM (인강)을'],
    ['디저트39', '디저트39를'],
    ['디즈니+', '디즈니+를'],
    ['KAYAK', 'KAYAK을'],
    ['SOOP', 'SOOP을'],
    ['ELSA Speak', 'ELSA Speak를'],
    ['trip.com', 'trip.com을'],
    ['KURUA 독립스프링 20cm', 'KURUA 독립스프링 20cm를'],
    ['럭스나인 독립스프링 매트리스 15cm', '럭스나인 독립스프링 매트리스 15cm를'],
    ['생수 2L', '생수 2L를'],
    ['쌀 10kg', '쌀 10kg을'],
    ['Saatva Classic', 'Saatva Classic을'],
    ['YouTube Music', 'YouTube Music을'],
    ['Tempur-Pedic', 'Tempur-Pedic을'],
    ['Buddy.ai English learning app', 'Buddy.ai English learning app을'],
    ['Ergosleep', 'Ergosleep을'],
    ['Jeep', 'Jeep를'],
    ['Facebook', 'Facebook을'],
  ])('reads letter names, digits and English endings: %s', (word, object) => {
    expect(withObject(word)).toBe(object);
  });

  it.each([
    ['ChatGPT', 'ChatGPT가'],
    ['네이버 AI 브리핑', '네이버 AI 브리핑이'],
    ['Claude', 'Claude가'],
    ['Gemini', 'Gemini가'],
    ['구글 AI 개요', '구글 AI 개요가'],
    ['네이버 AI탭', '네이버 AI탭이'],
  ])('reads every answer service name before 인용한 페이지: %s', (word, subject) => {
    expect(withSubject(word)).toBe(subject);
  });

  it.each([
    ['HelloTalk', 'HelloTalk을(를)', 'HelloTalk은(는)', 'HelloTalk이(가)'],
    ['A/S!', 'A/S!을(를)', 'A/S!은(는)', 'A/S!이(가)'],
    ['엘라비아 C3', '엘라비아 C3을(를)', '엘라비아 C3은(는)', '엘라비아 C3이(가)'],
    ['Grubhub', 'Grubhub을(를)', 'Grubhub은(는)', 'Grubhub이(가)'],
    ['K-StartHub', 'K-StartHub을(를)', 'K-StartHub은(는)', 'K-StartHub이(가)'],
    ['HiPP', 'HiPP을(를)', 'HiPP은(는)', 'HiPP이(가)'],
  ])(
    'falls back to both forms when the ending cannot be read: %s',
    (word, object, topic, subject) => {
      expect(withObject(word)).toBe(object);
      expect(withTopic(word)).toBe(topic);
      expect(withSubject(word)).toBe(subject);
    },
  );
});

describe('edition response count', () => {
  it('counts the stored responses behind the edition, grouped, not one run', () => {
    expect(editionResponsesLine(1091)).toBe('이번 에디션을 이룬 API 응답 1,091개');
    expect(editionResponsesLine(88)).toBe('이번 에디션을 이룬 API 응답 88개');
    expect(editionResponsesLine(1091)).not.toContain('실행');
  });
});
