import { useEffect, useRef, useState } from 'react';
import { api } from '../../lib/api.ts';
import { Button, ErrorNote } from '../../components/ui.tsx';

type TurnstileApi = {
  render(container: HTMLElement, options: Record<string, unknown>): string;
  remove(id: string): void;
};

const SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
let loading: Promise<TurnstileApi> | undefined;

function loadScript(): Promise<TurnstileApi> {
  loading ??= new Promise<TurnstileApi>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = SCRIPT;
    script.onload = () => resolve((window as unknown as { turnstile: TurnstileApi }).turnstile);
    script.onerror = () => {
      script.remove();
      loading = undefined; // so that Retry can try again
      reject(new Error('Turnstile did not load.'));
    };
    document.head.append(script);
  });
  return loading;
}

/**
 * Cloudflare's bot check. Usually invisible. A token works once, so give the
 * component a new `key` after every attempt.
 */
export function Turnstile({ onToken }: { onToken: (token: string | null) => void }) {
  const container = useRef<HTMLDivElement>(null);
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState('');

  useEffect(() => {
    let widget: string | undefined;
    let turnstile: TurnstileApi | undefined;
    let gone = false;
    const fail = () => {
      onToken(null);
      setError("We couldn't verify this browser.");
      return true; // handled, so Turnstile does not log it
    };
    const start = async () => {
      const { turnstileSiteKey } = await api<{ turnstileSiteKey: string }>('/auth/config');
      if (!turnstileSiteKey) {
        if (!gone) setError('Sign-in is not set up on this server yet.');
        return;
      }
      turnstile = await loadScript();
      if (gone || !container.current) return;
      widget = turnstile.render(container.current, {
        sitekey: turnstileSiteKey,
        theme: document.documentElement.dataset.theme === 'light' ? 'light' : 'dark',
        size: 'flexible',
        appearance: 'interaction-only',
        callback: onToken,
        'error-callback': fail,
        'expired-callback': () => onToken(null), // the widget renews it by itself
      });
    };
    start().catch(() => {
      if (!gone) fail();
    });
    return () => {
      gone = true;
      if (widget) turnstile?.remove(widget);
    };
  }, [attempt, onToken]);

  return (
    <>
      <div ref={container} />
      {error && (
        <div className="flex flex-col gap-2">
          <ErrorNote>{error}</ErrorNote>
          <Button
            variant="ghost"
            onClick={() => {
              setError('');
              setAttempt(attempt + 1);
            }}
          >
            Check again
          </Button>
        </div>
      )}
    </>
  );
}
