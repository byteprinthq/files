import { bytesToString } from '@pterodactyl/sdk';
const steps: [Intl.RelativeTimeFormatUnit, number][] = [
    ['year', 31_536_000],
    ['month', 2_592_000],
    ['day', 86_400],
    ['hour', 3600],
    ['minute', 60],
];

/** "3 hours ago" in the language of the reader. */
export function when(date: string, locale: string, now = Date.now()): string {
    const seconds = Math.min(0, (new Date(date).getTime() - now) / 1000);
    const [unit, size] = steps.find(([, size]) => -seconds >= size) ?? ['second', 1];
    return new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(unit === 'second' ? 0 : Math.trunc(seconds / size), unit);
}

export const exactly = (date: string, locale: string) => new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' }).format(new Date(date));
export const count = (number: number, locale: string) => new Intl.NumberFormat(locale).format(number);

/** A size that keeps its order in right-to-left text, where "62 Bytes" would turn into "Bytes 62". */
export const bytes = (size: number) => `\u2066${bytesToString(size)}\u2069`;
