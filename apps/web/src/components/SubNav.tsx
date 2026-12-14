import { NavLink } from 'react-router';

/** The parts of a page, such as Score, Devices and Activity. */
export function SubNav({ label, links }: { label: string; links: [to: string, text: string][] }) {
  return (
    <nav aria-label={label} className="flex gap-1 border-b border-line">
      {links.map(([to, text]) => (
        <NavLink
          key={to}
          to={to}
          end
          className="-mb-px flex min-h-11 items-center border-b-2 border-transparent px-3 font-medium text-fg-secondary hover:text-fg aria-[current]:border-accent aria-[current]:text-fg"
        >
          {text}
        </NavLink>
      ))}
    </nav>
  );
}
