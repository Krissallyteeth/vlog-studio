import { afterEach, describe, expect, it } from 'vitest';
import { applyLang } from '../src/i18n/index.js';
import { contentTypeOptions, normalizePost } from '../src/xhs/store.js';
import { followerCount, isProfileScreen, metricLines, noteExtras } from '../src/xhs/ocr-note.js';
import { captureCaption } from '../src/views/xhs/ocr.js';

afterEach(() => applyLang('ko'));

describe('profile screenshots', () => {
  const profile = (text) => [{ words: [{ text }] }];
  const caption = (lines) => captureCaption({
    status: 'done', profile: isProfileScreen(lines), followers: followerCount([lines]), result: { values:{} },
  });
  it('shows the account total even when there are no post metrics', () => {
    applyLang('ko');
    const lines = profile('13关注 3456粉丝 2.7万获赞与收藏');
    expect(metricLines(lines)).toEqual([]);
    expect(noteExtras([lines]).followers).toBe(3456);
    expect(caption(lines)).toBe('총 팔로워 3,456명');
    expect(caption(profile('0粉丝 12获赞与收藏'))).toBe('총 팔로워 0명');
    expect(caption(profile('粉丝 12获赞与收藏'))).toBe('팔로워 수 확인 필요');
  });
  it.each(['ko','en','zh'])('keeps profile results separate from new followers in %s', (lang) => {
    applyLang(lang);
    const text = caption(profile('28关注 987粉丝 3万获赞与收藏'));
    expect(text).toContain('987');
    const metric = captureCaption({ status:'done', profile:false, result:{values:{newFollowers:7}} });
    expect(metric).toContain('1');
    expect(metric).not.toContain('987');
  });
});

describe('Korean content type', () => {
  it('adds the type once to default and custom lists without mutating saved choices', () => {
    const contentTypes = ['custom','기타'];
    expect(contentTypeOptions({})).toContain('한국어');
    expect(contentTypeOptions({contentTypes})).toEqual(['custom','한국어','기타']);
    expect(contentTypeOptions({contentTypes:['한국어','custom']})).toEqual(['한국어','custom']);
    expect(contentTypes).toEqual(['custom','기타']);
    expect(contentTypeOptions({contentTypes,contentTypesVersion:1})).toEqual(contentTypes);
  });
  it('keeps Korean as a secondary type unless it is already primary', () => {
    expect(normalizePost({contentType:'여행',subTypes:['한국어']}).subTypes).toEqual(['한국어']);
    expect(normalizePost({contentType:'한국어',subTypes:['한국어','일상']}).subTypes).toEqual(['일상']);
  });
});
