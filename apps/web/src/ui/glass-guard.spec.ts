import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const stylesDir = join(__dirname, '..', 'styles');
const sheets = Object.fromEntries(
  readdirSync(stylesDir)
    .filter((name) => name.endsWith('.css'))
    .map((name) => [`../styles/${name}`, readFileSync(join(stylesDir, name), 'utf8')]),
) as Record<string, string>;
const sources = import.meta.glob(['../**/*.tsx', '../**/*.ts', '!../**/*.spec.*'], {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

describe('glass material', () => {
  it('lets only the glass stylesheet blur what is behind an element', () => {
    const offenders = Object.entries(sheets)
      .filter(([, css]) => /backdrop-filter/.test(css))
      .map(([path]) => path);
    expect(offenders).toEqual(['../styles/glass.css']);
  });

  it('does not set a backdrop filter from component code', () => {
    const offenders = Object.entries(sources)
      .filter(([, code]) => /backdrop-?filter|backdropFilter/.test(code))
      .map(([path]) => path);
    expect(offenders).toEqual([]);
  });

  it('keeps a solid fallback for reduced transparency, higher contrast and the solid setting', () => {
    const css = sheets['../styles/glass.css'] ?? '';
    expect(css).toContain('prefers-reduced-transparency: reduce');
    expect(css).toContain('prefers-contrast: more');
    expect(css).toContain("data-surface='solid'");
    expect(css).toContain('@supports not');
  });

  it('caps the blur radius at 24 pixels', () => {
    const css = Object.values(sheets).join('\n');
    const radii = [...css.matchAll(/--glass-blur:\s*(\d+)px/g)].map((match) => Number(match[1]));
    expect(radii.length).toBeGreaterThan(0);
    expect(Math.max(...radii)).toBeLessThanOrEqual(24);
  });
});
