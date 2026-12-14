import { useEffect, useState } from 'react';

const GLYPHS = '#%&@$*+=<>~0123456789abcdef';
const DURATION_MS = 400;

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
    const timer = setInterval(() => setShown(noise(text)), 50);
    const stop = setTimeout(() => setShown(null), DURATION_MS);
    return () => {
      clearInterval(timer);
      clearTimeout(stop);
    };
  }, [running, text]);
  return shown ?? text;
}
