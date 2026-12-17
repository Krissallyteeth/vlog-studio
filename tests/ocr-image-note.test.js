import { describe, expect, it } from 'vitest';
import { noteExtras } from '../src/xhs/ocr-note.js';
import { audienceFromRows } from '../src/xhs/ocr-note.js';
import { confirmByPeer, totalsFromChannels } from '../src/xhs/ocr-parse.js';
import { nameFromRead, rereadChannelCounts, shareOf } from '../src/views/xhs/ocr-reread.js';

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

describe('audience charts over several screenshots', () => {
  it('separates digits following an age label and skips impossible percentages', () => {
    const lines = ['年龄分布', '<18 4%', '18-24 26%', '25-34 38%', '35-44 220%', '>44 10%'].map(L);
    expect(noteExtras([lines]).audience.age).toEqual({ '<18':0.04, '18-24':0.26, '25-34':0.38, '>44':0.1 });
  });

  it('accepts a lost decimal only when channel and overall impressions agree', () => {
    const lines = ['视频推荐 60%', '此渠道详细数据', '曝光数 360 观看数 360', '占总曝光 225% 占总观看 60%'].map(L);
    const channel = exposure => noteExtras([lines], {exposure}).channels.videoRec;
    expect(channel(1600).shareExposure).toBe(0.225);
    expect(channel(1800).shareExposure).toBeUndefined();
    expect(channel().shareExposure).toBeUndefined();
  });

  it('rows above the first heading of a scrolled screenshot belong to the chart before it', () => {
    // As on the screen: the name at the left edge, the bar, the share at the right edge (900 px wide).
    const R = (name, pct) => line(W(name, 60), W('《', 230), W(pct, 790));
    const first = [L('城市 分 布'), R('北京', '30%'), R('上海', '20%')];
    const second = [R('上海', '20%'), R('广州', '10%'), L('城市 等 级'), R('二线城市', '40%'), L('兴趣 分 布'), R('美食', '15%')];
    const e = noteExtras([first, second], { year: 2026 });
    expect(e.audience.city).toEqual({ 北京: 0.3, 上海: 0.2, 广州: 0.1 });
    expect(e.audience.interest).toEqual({ 美食: 0.15 });
    expect(e.rows.find((r) => r.sec === 'tier').name).toBe('二线城市');
  });

  it('checks the largest-first order inside one screenshot, and drops a name read with two shares', () => {
    const rows = [
      { sec: 'city', img: 0, y0: 10, name: '北京', value: 0.05 },
      { sec: 'city', img: 0, y0: 20, name: '上海', value: 0.2 }, // larger below: 北京 was misread
      { sec: 'city', img: 1, y0: 5, name: '广州', value: 0.3 }, // another screenshot: not compared
      { sec: 'city', img: 1, y0: 15, name: '上海', value: 0.2 },
      { sec: 'city', img: 1, y0: 25, name: '深圳', value: 0.02 },
      { sec: 'city', img: 2, y0: 5, name: '深圳', value: 0.03 },
    ];
    expect(audienceFromRows(rows, 'city')).toEqual({ 上海: 0.2, 广州: 0.3 });
  });

  it('second readings: known names only, shares with stray letters', () => {
    expect(nameFromRead('海外', 'city')).toBe('海外');
    expect(nameFromRead('每仆', 'city')).toBe('');
    expect(nameFromRead('家 居家 装', 'interest')).toBe('家居家装');
    expect(nameFromRead('二 线 城市', 'tier')).toBe('二线城市');
    expect(shareOf('1M1%')).toBe(0.11);
    expect(shareOf('48% |')).toBe(0.48);
    expect(shareOf('48')).toBeNull();
    expect(shareOf('48', { digitsOnly: true })).toBe(0.48);
    expect(shareOf('120%')).toBeNull();
  });
});

describe('totalsFromChannels', () => {
  it('offers total views to check when the rounded share pins one number, never confirms it', () => {
    const r = totalsFromChannels({}, { home: { views: 24, shareViews: 0.8, exposure: 300, shareExposure: 0.75 } });
    expect(r.views).toMatchObject({ status: 'check', options: [{ candidate: 30, reason: 'calc' }] });
    expect(r.exposure).toBeUndefined(); // 300 ÷ 74.5–75.5% is 398–402: not one number
    expect(totalsFromChannels({ views: { status: 'ok', value: 31 } }, { home: { views: 24, shareViews: 0.8 } }).views.value).toBe(31);
  });
});

describe('channel count repair', () => {
  it('rereads two joined counts separately, retaining the source and rejecting uncertain digits', async () => {
    const labels = line(W('评论',130),W('收藏',520));
    const merged = line(W('???????????',130));
    const lines = [L('此渠道详细数据'),L('转化率 12%'),labels,merged];
    const fixed = await rereadChannelCounts(lines, async box => ({text:box.x0 < 300 ? '4' : '16', confidence:90}));
    expect(noteExtras([fixed]).channels.home).toMatchObject({comments:4,favs:16});
    expect(await rereadChannelCounts(lines, async () => ({text:'9',confidence:30}))).toBe(lines);
    expect(lines[3]).toBe(merged);
  });
});
