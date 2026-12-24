import { http, useExtensionTranslation } from '@pterodactyl/sdk';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import english from '../resources/lang/en/ui.php?raw';
import { fill, parse, short, type Texts } from './texts';

const NAME = 'ext-files::ui';
/** The panel tries for minutes before it gives up. Nobody waits that long in front of an empty page. */
const PATIENCE = 6_000;
/** Once waited for, so that every further part of a page does not wait anew. */
let waited = false;
/** Comes with the page, for the case that no words can be loaded. */
const spare = parse(english);

async function ask(language: string): Promise<Texts> {
    const { data } = await http.get<Record<string, Record<string, Texts>>>('/locales/locale.json', { params: { locale: language, namespace: NAME }, timeout: 8_000 });
    const words = data[language]?.[NAME];
    // While the panel is being rebuilt it may answer with nothing. That must not stay.
    if (words?.title === undefined) throw new Error('no words');
    return words;
}

/** Nothing when it fails twice. An answer like any other: thrown, it would be asked for again by each part that appears, and the page would come and go. */
async function load(language: string): Promise<Texts | null> {
    try {
        return await ask(language);
    } catch {
        await new Promise((next) => setTimeout(next, 700));
        return ask(language).catch(() => null);
    }
}

/**
 * The words of resources/lang/<language>/ui.php. Text for people never stands in the code.
 *
 * With any language but English the panel asks for two languages in one request ("de+en"), and its own route refuses that.
 * Nothing is loaded then and people would read the names of the words. In that case the one language is asked for by itself.
 * The same is done when the panel has no answer after a few seconds.
 * Until something is there `ready` is false and every word is empty; when it cannot be loaded, the words are English.
 */
export function useWords() {
    const { t: panel, locale, ready: asked } = useExtensionTranslation('ui');
    const [late, setLate] = useState(waited);
    useEffect(() => {
        if (asked || late) return;
        const timer = setTimeout(() => {
            waited = true;
            setLate(true);
        }, PATIENCE);
        return () => clearTimeout(timer);
    }, [asked, late]);
    const missing = asked ? panel('title') === 'title' : late;
    const language = short(locale);
    const { data } = useQuery({
        queryKey: ['ext', 'files', 'words', language],
        queryFn: () => load(language),
        enabled: missing,
        staleTime: Infinity,
        gcTime: Infinity,
    });
    const own = missing && data !== undefined;
    const ready = own || (asked && !missing);
    const t = (key: string, values?: Record<string, string | number>): string => {
        if (!ready) return '';
        const said = own ? fill(data ?? {}, key, values, locale) : panel(key, values);
        return said === key ? fill(spare, key, values, 'en') : said;
    };
    return { locale, t, ready };
}
