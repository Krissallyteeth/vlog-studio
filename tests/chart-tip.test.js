import { expect, it } from 'vitest';
import { chartTipPosition } from '../src/views/xhs/charts.js';

const plot = { width:460, tipWidth:320, tipHeight:100, above:150, below:300 };

it('centers details near the selected post without overflowing either edge', () => {
  expect(chartTipPosition({...plot,x:46}).left).toBe(0);
  expect(chartTipPosition({...plot,x:220}).left).toBe(60);
  expect(chartTipPosition({...plot,x:446}).left).toBe(140);
  expect(chartTipPosition({...plot,width:290,tipWidth:290,x:240}).left).toBe(0);
});

it('prefers above, flips near the top bar and chooses more room for tall notes', () => {
  expect(chartTipPosition({...plot,x:230}).onTop).toBe(true);
  expect(chartTipPosition({...plot,x:230,above:107}).onTop).toBe(false);
  expect(chartTipPosition({...plot,x:230,tipHeight:200,below:75}).onTop).toBe(true);
});
