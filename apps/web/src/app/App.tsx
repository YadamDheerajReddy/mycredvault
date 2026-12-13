import { ServerStatus } from '../components/ServerStatus.tsx';

/** Phase 0 placeholder. Replaced by the real routes in Phase 2. */
export function App() {
  return (
    <main className="bg-fortress flex min-h-dvh flex-col items-center justify-center gap-6 px-6 py-16 text-center">
      <img src="/favicon.svg" alt="" width={56} height={56} />
      <div className="flex max-w-xl flex-col gap-4">
        <p className="font-semibold">MyCredVault</p>
        <h1 className="text-4xl font-bold tracking-tight text-balance sm:text-[44px] sm:leading-13">
          Your secrets. Only yours.
        </h1>
        <p className="text-pretty text-fg-secondary">
          A personal vault that encrypts everything on your device before it is uploaded. It is
          still being built, so there is nothing to sign in to yet.
        </p>
      </div>
      <ServerStatus />
    </main>
  );
}
