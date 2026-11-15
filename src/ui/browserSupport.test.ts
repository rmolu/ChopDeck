import { describe, expect, it } from 'vitest';
import { isTestedBrowser } from './browserSupport';

const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko)';

describe('browser notice', () => {
  it('accepts desktop Chrome and Edge 130+', () => {
    expect(isTestedBrowser(`${mac} Chrome/131.0.0.0 Safari/537.36`)).toBe(true);
    expect(isTestedBrowser(`${mac} Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0`)).toBe(true);
  });
  it('flags everything else', () => {
    expect(isTestedBrowser(`${mac} Chrome/120.0.0.0 Safari/537.36`)).toBe(false);
    expect(isTestedBrowser('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15')).toBe(false);
    expect(isTestedBrowser('Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:128.0) Gecko/20100101 Firefox/128.0')).toBe(false);
    expect(isTestedBrowser('Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36')).toBe(false);
  });
});
