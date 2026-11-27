import { maskPhone } from './mask-phone.util.js';

describe('maskPhone', () => {
  it('keeps country code and last four digits', () => {
    expect(maskPhone('+919812345678')).toBe('+91******5678');
  });

  it('returns null when empty', () => {
    expect(maskPhone(null)).toBeNull();
  });
});
