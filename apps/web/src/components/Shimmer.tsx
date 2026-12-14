import { useEffect, useState } from 'react';

const GLYPHS = '#%&@$*+=<>~0123456789abcdef';
const DURATION_MS = 400;
const FRAME_MS = 50;

function noise(text: string): string {
  const random = crypto.getRandomValues(new Uint8Array(text.length));
  return text.replace(/\S/g, (_, i: number) => GLYPHS.charAt((random[i] ?? 0) % GLYPHS.length));
}

/** After a save, text is random glyphs for a moment: it was just encrypted. Only for looks. */
export function Shimmer({ text, on }: { text: string; on: boolean }) {
  const [shown, setShown] = useState(() =>
    on && !matchMedia('(prefers-reduced-motion: reduce)').matches ? noise(text) : null,
  );
  const running = shown !== null;
  useEffect(() => {
    if (!running) return;
    // One timer for both: a second one to stop could be overtaken by the next noise,
    // and the text would stay unreadable.
    let frames = DURATION_MS / FRAME_MS;
    const timer = setInterval(() => {
      if (--frames > 0) return setShown(noise(text));
      clearInterval(timer);
      setShown(null);
    }, FRAME_MS);
    return () => clearInterval(timer);
  }, [running, text]);
  return shown ?? text;
}
