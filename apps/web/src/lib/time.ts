export const date = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium' });
export const dateTime = new Intl.DateTimeFormat('en-IN', {
  dateStyle: 'medium',
  timeStyle: 'short',
});

const UNITS = [
  ['year', 365 * 24 * 3600],
  ['month', 30 * 24 * 3600],
  ['week', 7 * 24 * 3600],
  ['day', 24 * 3600],
  ['hour', 3600],
  ['minute', 60],
] as const;
const format = new Intl.RelativeTimeFormat('en', { style: 'narrow', numeric: 'auto' });

/** "2d ago". For lists, where the exact time would be noise. */
export function ago(time: number, now = Date.now()): string {
  const seconds = (now - time) / 1000;
  const unit = UNITS.find(([, size]) => seconds >= size);
  return unit ? format.format(-Math.floor(seconds / unit[1]), unit[0]) : 'now';
}
