import { describe, expect, it } from 'vitest';
import { translate } from './i18n';

describe('translate', () => {
  it('returns Indonesian and English strings', () => {
    expect(translate('id', 'nav.markets')).toBe('Pasar');
    expect(translate('en', 'nav.markets')).toBe('Markets');
  });

  it('interpolates variables', () => {
    expect(translate('en', 'compare.needTwo')).toContain('two');
    expect(translate('id', 'compare.needTwo')).toContain('dua');
  });
});
