import { describe, expect, it } from 'vitest';
import { renderHeadersFile, SECURITY_HEADERS } from '../src/index.ts';

const csp = SECURITY_HEADERS['Content-Security-Policy'] ?? '';

describe('security headers', () => {
  it('never allows inline code, eval or wildcard sources', () => {
    expect(csp).not.toContain("'unsafe-inline'");
    expect(csp).not.toContain("'unsafe-eval'");
    expect(csp).not.toMatch(/(^|\s)(\*|https?:)(\s|;|$)/);
  });

  it('denies by default and enforces Trusted Types', () => {
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("require-trusted-types-for 'script'");
  });

  it('writes every header to the _headers file', () => {
    const file = renderHeadersFile();
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
      expect(file).toContain(`  ${name}: ${value}\n`);
    }
  });

  it("stays within Cloudflare's 2,000 character line limit", () => {
    for (const line of renderHeadersFile().split('\n')) expect(line.length).toBeLessThan(2000);
  });
});
