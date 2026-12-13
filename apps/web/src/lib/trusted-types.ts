type PolicyFactory = {
  createPolicy(name: string, rules: { createScriptURL(url: string): string }): unknown;
};

const TURNSTILE = 'https://challenges.cloudflare.com/turnstile/';

/**
 * The CSP allows one policy, and this is all it permits: loading the Turnstile
 * script. Every other string that reaches a script or HTML sink is refused.
 */
export function installTrustedTypes(): void {
  const { trustedTypes } = window as { trustedTypes?: PolicyFactory };
  trustedTypes?.createPolicy('default', {
    createScriptURL: (url) => {
      if (url.startsWith(TURNSTILE)) return url;
      throw new TypeError('Blocked script URL.');
    },
  });
}
