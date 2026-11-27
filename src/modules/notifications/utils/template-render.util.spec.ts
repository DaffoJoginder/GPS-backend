import { describe, expect, it } from 'vitest';
import { renderTemplate } from './template-render.util.js';

describe('renderTemplate', () => {
  it('substitutes known variables', () => {
    expect(renderTemplate('Vehicle {{vehicle}} is {{minutes}} min away', { vehicle: 'DL1PC1234', minutes: 5 })).toBe(
      'Vehicle DL1PC1234 is 5 min away',
    );
  });

  it('renders correctly regardless of the surrounding language text (Hindi + English)', () => {
    expect(renderTemplate('{{vehicle}} अब {{minutes}} मिनट दूर है', { vehicle: 'DL1PC1234', minutes: 5 })).toBe(
      'DL1PC1234 अब 5 मिनट दूर है',
    );
  });

  it('leaves an unknown placeholder untouched instead of silently dropping it', () => {
    expect(renderTemplate('Hello {{unknownVar}}', {})).toBe('Hello {{unknownVar}}');
  });

  it('tolerates extra whitespace inside the braces', () => {
    expect(renderTemplate('{{ vehicle }}', { vehicle: 'X' })).toBe('X');
  });
});
