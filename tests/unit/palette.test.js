// Every text/background pair the app uses must stay readable (WCAG AA: 4.5:1 for normal text)
// in both light and dark mode, whatever colours the palette ends up with.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const css = readFileSync(join(import.meta.dirname, '..', '..', 'src', 'styles.css'), 'utf8');

function vars(block) {
  return Object.fromEntries([...block.matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{6})\b/g)].map((m) => [m[1], m[2]]));
}
const light = vars(css.slice(css.indexOf(':root {'), css.indexOf('@media (prefers-color-scheme: dark)')));
const darkBlock = css.slice(css.indexOf('@media (prefers-color-scheme: dark)'));
const dark = { ...light, ...vars(darkBlock.slice(0, darkBlock.indexOf('\n}\n'))) };

function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

const PAIRS = [
  ['text', 'bg'], ['text', 'surface'], ['muted', 'bg'], ['muted', 'surface'],
  ['brand-text', 'brand'], ['cta-text', 'cta'], ['brand-ink', 'surface'],
  ['good', 'good-bg'], ['bad', 'bad-bg'], ['warn', 'warn-bg'], ['code-ink', 'code-bg'], ['text', 'surface-2'],
];

describe('colour palette', () => {
  it('uses the chosen brand colours in light mode', () => {
    expect(light.bg.toUpperCase()).toBe('#F2FBF7');
    expect(light.brand.toUpperCase()).toBe('#0E7C5B');
    expect(light.cta.toUpperCase()).toBe('#FF5E5B');
  });

  for (const [mode, palette] of [['light', light], ['dark', dark]]) {
    it(`keeps text readable in ${mode} mode`, () => {
      for (const [fg, bg] of PAIRS) {
        expect(palette[fg], `--${fg}`).toBeDefined();
        expect(palette[bg], `--${bg}`).toBeDefined();
        expect(contrast(palette[fg], palette[bg]), `--${fg} on --${bg} (${mode})`).toBeGreaterThanOrEqual(4.5);
      }
    });
  }
});
