import {
  ArrowDown,
  ArrowRight,
  Database,
  Eye,
  EyeOff,
  Laptop,
  type LucideIcon,
  Server,
} from 'lucide-react';
import { useEffect } from 'react';
import { Link } from 'react-router';

const REPO = 'https://github.com/YadamDheerajReddy/mycredvault';

const STATIONS: { icon: LucideIcon; name: string; text: string; sample: string }[] = [
  {
    icon: Laptop,
    name: 'Your device',
    text: 'Your master password becomes a key here. Everything is encrypted here and can only be read here.',
    sample: 'maya · Plum7-canyon',
  },
  {
    icon: Server,
    name: 'Server',
    text: 'Checks who you are without ever receiving your password, and passes the scrambled bytes on.',
    sample: '{"v":1,"ct":"pZ3k9QvX0c…"}',
  },
  {
    icon: Database,
    name: 'Database',
    text: 'Keeps the scrambled bytes. Whoever copies it has nothing to read and no key.',
    sample: 'b64:9fQe71RkzWm2…',
  },
];

const KNOWN = [
  'The email address you sign in with',
  'When you signed in, from which IP address, country and kind of device. The full address is cut after 90 days, and the record is deleted after a year',
  'How many items and files there are, roughly how large each one is, and when it changed',
  'The public half of your passkeys, and the key of your sign-in authenticator if you use one',
];
const UNKNOWN = [
  'Your master password, not even while you sign in',
  'Your Recovery Key and every other key of the vault',
  'Titles, usernames, passwords, websites, notes, tags and folders',
  'The names and contents of your files',
];

const THREATS: { title: string; answer: string; left: string }[] = [
  {
    title: 'Someone steals the database',
    answer:
      'Everything in the vault is encrypted with XChaCha20-Poly1305. Guessing your password also takes a key that is not in the database.',
    left: 'Low',
  },
  {
    title: 'Someone takes over the whole server account',
    answer:
      'They can start guessing your master password. A slow key derivation (Argon2id) and a strong password make every guess expensive.',
    left: 'Medium to low',
  },
  {
    title: 'The server sends a manipulated app',
    answer:
      'Every release is built automatically from the public code after all checks pass, and the hash of every file is published. No website can rule this out completely.',
    left: 'Medium',
  },
  {
    title: 'A fake sign-in page',
    answer:
      'Passkeys work only on the real address, so there is nothing a copy of the page could use.',
    left: 'Very low',
  },
  {
    title: 'A leaked or guessed password',
    answer:
      'Signing in also takes a passkey or a code. Guessing is limited, locks the account for a while, and leaves a trace.',
    left: 'Very low',
  },
  {
    title: 'Malicious code on this page',
    answer:
      'The browser runs only our own files. Text is never turned into page code, and scripts cannot read the session cookie.',
    left: 'Low',
  },
  {
    title: 'A server that hides or rolls back items',
    answer:
      'Your device signs the list of all items after every change and checks it at each unlock. Anything missing or old raises an alarm.',
    left: 'Low',
  },
  {
    title: 'A lost or stolen device',
    answer:
      'The vault locks by itself, copied passwords are cleared, and Panic Lock signs out every device at once.',
    left: 'Low to medium',
  },
  {
    title: 'Malware on your own device',
    answer:
      'It can see what you see. No password manager can prevent that. Keep your device up to date.',
    left: 'High, accepted',
  },
];

/** Public and static: how the vault works and what it cannot do (Doc 03 §9). */
export function SecurityPage() {
  useEffect(() => {
    document.title = 'How MyCredVault protects your secrets';
    return () => {
      document.title = 'MyCredVault';
    };
  }, []);
  return (
    <div className="bg-fortress min-h-dvh">
      <header className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-4 py-5">
        <span className="flex items-center gap-3 font-semibold">
          <img src="/favicon.svg" alt="" width={28} height={28} />
          MyCredVault
        </span>
        <Link
          to="/"
          className="inline-flex min-h-11 items-center font-medium text-accent hover:underline"
        >
          Open the vault
        </Link>
      </header>
      <main className="mx-auto flex max-w-5xl flex-col gap-16 px-4 pt-8 pb-20">
        <div className="flex max-w-2xl flex-col gap-3">
          <h1 className="heading-1 text-balance">The server cannot read your vault</h1>
          <p className="text-pretty text-fg-secondary">
            MyCredVault encrypts everything on your device before it is sent. This page shows what
            that protects you from, and what it does not.
          </p>
        </div>

        <section aria-labelledby="journey" className="flex flex-col gap-5">
          <h2 id="journey" className="heading-2">
            The path of a password
          </h2>
          <ol className="grid grid-cols-1 gap-3 md:grid-cols-[1fr_auto_1fr_auto_1fr]">
            {STATIONS.map((station, i) => (
              <Station key={station.name} {...station} first={i === 0} />
            ))}
          </ol>
        </section>

        <section aria-labelledby="knows" className="flex flex-col gap-5">
          <h2 id="knows" className="heading-2">
            What the server knows
          </h2>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <Facts icon={EyeOff} tone="text-accent" title="It never learns" facts={UNKNOWN} />
            <Facts icon={Eye} tone="text-warn" title="It does see" facts={KNOWN} />
          </div>
          <p className="text-pretty text-fg-secondary">
            There are no trackers and no adverts. When you check passwords for breaches, 5 of 40
            characters of a password’s fingerprint go to Have I Been Pwned through our server. Your
            settings let you export everything or delete it for good.
          </p>
        </section>

        <section aria-labelledby="threats" className="flex flex-col gap-5">
          <h2 id="threats" className="heading-2">
            What could go wrong
          </h2>
          <dl className="card divide-y divide-line">
            {THREATS.map(({ title, answer, left }) => (
              <div key={title} className="grid gap-x-6 gap-y-1 p-4 md:grid-cols-[14rem_1fr_11rem]">
                <dt className="font-medium">{title}</dt>
                <dd className="text-pretty text-fg-secondary">{answer}</dd>
                <dd className="small text-fg-secondary md:text-right">
                  Risk left: <span className="text-fg">{left}</span>
                </dd>
              </div>
            ))}
          </dl>
        </section>

        <section aria-labelledby="check" className="flex max-w-2xl flex-col gap-3">
          <h2 id="check" className="heading-2">
            Check it yourself
          </h2>
          <p className="text-pretty text-fg-secondary">
            The code is public, and so is the full threat model. In the vault, X-Ray Mode shows any
            item exactly as the server holds it.
          </p>
          <ul className="flex flex-col">
            <Out to={REPO}>Source code</Out>
            <Out to={`${REPO}/blob/main/docs/THREAT_MODEL.md`}>Threat model</Out>
            <Out to={`${REPO}/releases`}>Hashes of every release</Out>
            <Out to={`${REPO}/security/policy`}>Report a vulnerability</Out>
          </ul>
        </section>
      </main>
    </div>
  );
}

function Station({
  icon: Icon,
  name,
  text,
  sample,
  first,
}: (typeof STATIONS)[number] & { first: boolean }) {
  return (
    <>
      {!first && (
        <li aria-hidden="true" className="flex items-center justify-center text-fg-muted">
          <ArrowDown size={20} className="md:hidden" />
          <ArrowRight size={20} className="hidden md:block" />
        </li>
      )}
      <li className={`card flex min-w-0 flex-col gap-3 p-5 ${first ? 'border-accent/50' : ''}`}>
        <h3 className="flex items-center gap-2 font-medium">
          <Icon aria-hidden="true" size={18} className={first ? 'text-accent' : 'text-fg-muted'} />
          {name}
        </h3>
        <p className="text-pretty text-fg-secondary">{text}</p>
        <p
          className={`mt-auto truncate rounded-md border border-line bg-base px-3 py-2 font-mono text-[13px] leading-5 ${first ? 'text-fg' : 'text-fg-muted'}`}
        >
          <span className="sr-only">For example: </span>
          {sample}
        </p>
      </li>
    </>
  );
}

type FactsProps = { icon: LucideIcon; tone: string; title: string; facts: string[] };
function Facts({ icon: Icon, tone, title, facts }: FactsProps) {
  return (
    <div className="card flex flex-col gap-3 p-5">
      <h3 className="flex items-center gap-2 font-medium">
        <Icon aria-hidden="true" size={18} className={tone} />
        {title}
      </h3>
      <ul className="flex list-disc flex-col gap-2 pl-5 text-fg-secondary marker:text-fg-muted">
        {facts.map((fact) => (
          <li key={fact} className="text-pretty">
            {fact}
          </li>
        ))}
      </ul>
    </div>
  );
}

const Out = ({ to, children }: { to: string; children: string }) => (
  <li>
    <a
      href={to}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex min-h-11 items-center font-medium text-accent hover:underline"
    >
      {children}
      <span className="sr-only"> (opens a new tab)</span>
    </a>
  </li>
);
