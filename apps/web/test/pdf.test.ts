import { describe as group, expect, it } from 'vitest';
import { describe } from '../src/features/security/events.ts';
import { emergencyKit, pdf } from '../src/lib/pdf.ts';

group('the Emergency Kit', () => {
  const groups = Array.from({ length: 13 }, (_, i) => `AB${String(i).padStart(2, '0')}`);
  const file = emergencyKit(groups, 'me@example.com', 'https://vault.example');

  it('holds what the owner needs', () => {
    for (const text of [...groups, 'me@example.com', 'https://vault.example']) {
      expect(file).toContain(`(${text}) Tj`);
    }
  });

  it('is a PDF whose index points at its objects', () => {
    expect(file).toMatch(/^%PDF-1\.4\n/);
    expect(file).toMatch(/^[\x20-\x7e\n]+$/);
    const start = Number(/startxref\n(\d+)/.exec(file)?.[1]);
    expect(file.slice(start, start + 4)).toBe('xref');
    const offsets = [...file.slice(start).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) =>
      Number(m[1]),
    );
    expect(offsets).toHaveLength(7);
    offsets.forEach((offset, i) =>
      expect(file.slice(offset)).toMatch(new RegExp(`^${i + 1} 0 obj`)),
    );
    const [, length, stream] = /Length (\d+) >>\nstream\n([^]*?)\nendstream/.exec(file) ?? [];
    expect(stream).toHaveLength(Number(length));
  });

  it('escapes what would end a text', () => {
    expect(pdf([{ text: 'a(b)\\é', x: 0, y: 0, size: 1 }])).toContain('(a\\(b\\)\\\\?) Tj');
  });
});

it('the activity log speaks plainly, and survives unknown events', () => {
  expect(
    describe({ type: 'auth.login.failed', detail: { stage: 'totp', reason: 'code' } }),
  ).toContain('Wrong code');
  expect(describe({ type: 'session.panic', detail: { count: 3 } })).toContain('3 devices');
  expect(describe({ type: 'auth.passkey_added', detail: null })).toContain('Passkey added');
  expect(describe({ type: 'something.new', detail: null })).toBe('something.new');
});
