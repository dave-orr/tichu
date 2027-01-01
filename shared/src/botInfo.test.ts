import { describe, it, expect } from 'vitest';
import { parseBotInfo, botShortName, botLabel } from './botInfo.js';

describe('bot info', () => {
  it('reads the bot and build from a join body', () => {
    expect(parseBotInfo({ name: 'Tichu AI', bot: 'dnet:nets/dnet4-c2849.dnet', build: '2ca812c' }))
      .toEqual({ bot: 'dnet:nets/dnet4-c2849.dnet', build: '2ca812c' });
    expect(parseBotInfo({ bot: 'h2' })).toEqual({ bot: 'h2', build: null });
  });

  it('ignores a missing or unsafe identity', () => {
    expect(parseBotInfo({ name: 'Tichu AI' })).toBeNull();
    expect(parseBotInfo(undefined)).toBeNull();
    expect(parseBotInfo({ bot: 'has space' })).toBeNull();
    expect(parseBotInfo({ bot: '<b>'.repeat(50) })).toBeNull();
    expect(parseBotInfo({ bot: 'h2', build: 'x'.repeat(41) })).toEqual({ bot: 'h2', build: null });
  });

  it('shortens model paths', () => {
    expect(botShortName('dnet:nets/dnet4-c2849.dnet')).toBe('dnet4-c2849');
    expect(botShortName('dsearch:runs/big')).toBe('dsearch:big');
    expect(botShortName('eg:pimc20')).toBe('eg:pimc20');
    expect(botShortName('h2')).toBe('h2');
  });

  it('labels a bot with its build', () => {
    expect(botLabel({ bot: 'dnet:nets/dnet4-c2849.dnet', build: '2ca812c' })).toBe('dnet4-c2849 · 2ca812c');
    expect(botLabel({ bot: 'h2', build: null })).toBe('h2');
  });
});
