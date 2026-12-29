import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { StatusPill } from './status-pill';

describe('StatusPill', () => {
  it.each(['ok', 'warn', 'info', 'bad', 'neutral'] as const)(
    'ton « %s » : un texte et une icône décorative, pas la couleur seule (WCAG 1.4.1)',
    (tone) => {
      const out = renderToStaticMarkup(<StatusPill tone={tone}>Payée</StatusPill>);
      expect(out).toMatch(/<svg[^>]*aria-hidden="true"/);
      expect(out).toContain('Payée</span>');
    },
  );
});
