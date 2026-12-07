import { describe, expect, it } from 'vitest';
import { noteExtras } from '../src/xhs/ocr-note.js';
import { confirmByPeer } from '../src/xhs/ocr-parse.js';

// Fictional numbers only. Lines as the OCR engine gives them (spaces between characters).
const W = (text, x0) => ({ text, bbox: { x0, y0: 0, x1: x0 + 40 * text.length, y1: 30 }, confidence: 95 });
const line = (...words) => ({ text: words.map((w) => w.text).join(' '), words });
const L = (text) => line(...text.split(' ').map((t, i) => W(t, 40 + i * 60)));

describe('图文 data screens', () => {
  it('reads 个人主页 and fills the highlighted channel only when its detail block leaves exactly it', () => {
    const sources = [L('个人 主页 20%'), L('关注 页 面 10%'), L('搜索 5%'), L('其他 来源 5%')];
    const block = [L('此 渠道 详细 数据'), L('转化 率 5%'), L('互动 率 10%'), L('曝光 数 400 观看 数 20'), L('占 总 曝光 80% 占 总 观看 60%')];
    const e = noteExtras([[...sources, ...block]], { year: 2026 });
    expect(e.sources).toMatchObject({ profile: 0.2, followPage: 0.1, search: 0.05, other: 0.05, home: 0.6 });
    expect(e.sourcesDerived).toEqual(['home']);
    // A share that the listed ones do not leave is not used.
    const off = noteExtras([[...sources.slice(1), ...block]], { year: 2026 });
    expect(off.sources.home).toBeUndefined();
  });

  it('joins a detail block scrolled over two screenshots and reads the watch time under a misread label', () => {
    const first = [L('此 渠道 详细 数据'), L('转化 率 5%'), L('互动 率 10%'), L('曝光 数 400 观看 数 20')];
    const label = line(W('平均', 100), W('观看', 180), W('时', 260), W('长', 300), W('mEE', 500));
    const values = line(W('20.5', 100), W('秒', 230), W('1', 500));
    const second = [L('此 渠道 详细 数据'), L('曝光 数 400 观看 数 20'), L('占 总 曝光 80% 占 总 观看 60%'), label, values];
    const e = noteExtras([first, second], { year: 2026 });
    expect(e.channels.home).toMatchObject({ exposure: 400, views: 20, shareViews: 0.6, avgWatch: 20.5, likes: 1 });
  });

  it('keeps an age share read without "%" only when it is exactly what is left', () => {
    const ages = (mid) => [L('年龄 分 布'), L('<18 @ 5%'), L('18-24 @ 20%'), L(`25-34 《${mid}`), L('35-44 @ 15%'), L('>44 @ 10%')];
    expect(noteExtras([ages('50')], { year: 2026 }).audience.age['25-34']).toBe(0.5);
    expect(noteExtras([ages('40')], { year: 2026 }).audience.age['25-34']).toBeUndefined();
  });
});

describe('confirmByPeer', () => {
  const check = (candidate, text) => ({ status: 'check', options: [{ status: 'check', candidate, text, reason: 'format' }] });
  it('confirms 平均观看时长 read as "%" with the comparison sheet\'s seconds', () => {
    const m = confirmByPeer({ avgWatch: check(0.205, '20.5%') }, { avgWatch: { value: 20.5, median: 15 } });
    expect(m.avgWatch).toMatchObject({ status: 'ok', value: 20.5 });
  });
  it('does not fill a card that was not read, nor a different number', () => {
    expect(confirmByPeer({}, { avgWatch: { value: 20.5 } }).avgWatch).toBeUndefined();
    expect(confirmByPeer({ avgWatch: check(0.3, '30%') }, { avgWatch: { value: 20.5 } }).avgWatch.status).toBe('check');
  });
});
