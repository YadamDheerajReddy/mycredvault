import { CopyButton } from '../../components/CopyButton.tsx';
import { Generator } from './Generator.tsx';
import { useGenerator } from './options.ts';

/** /app/generator */
export function GeneratorPage() {
  const history = useGenerator((state) => state.history);
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-8 p-5 sm:p-8">
      <header className="flex flex-col gap-1">
        <h1 className="heading-1">Generator</h1>
        <p className="text-pretty text-fg-secondary">Made on this device and sent nowhere.</p>
      </header>
      <Generator />
      {history.length > 0 && (
        <section className="flex flex-col gap-3">
          <div>
            <h2 className="heading-2">Recent</h2>
            <p className="small text-fg-secondary">
              The last 10, in memory only. They are forgotten when the vault locks.
            </p>
          </div>
          <ul className="card divide-y divide-line">
            {history.map((value, i) => (
              <li key={value} className="flex items-center gap-2 py-1 pr-1 pl-4">
                <span className="min-w-0 flex-1 truncate font-mono text-sm">{value}</span>
                <CopyButton label={`Copy recent value ${i + 1}`} value={value} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
