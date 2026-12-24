import { Fragment, useMemo, useState } from 'react';
import { compare, fold, linesOf, pairs, type Row } from './diff';
import { useReveal, Veiled, type Source } from './Veil';
import { count } from './when';
import { useWords } from './words';

/** Two texts beside each other. On a phone, below each other in one column. */
export default function Compare({ before, after, titles, sources }: { before: string; after: string; titles: [string, string]; sources: [Source, Source] }) {
    const { t, locale } = useWords();
    const { parts, gone, fresh } = useMemo(() => {
        const rows = compare(linesOf(before), linesOf(after));
        return { parts: fold(pairs(rows)), gone: rows.filter((row) => row.kind === 'gone').length, fresh: rows.filter((row) => row.kind === 'new').length };
    }, [before, after]);
    const [open, setOpen] = useState<ReadonlySet<number>>(new Set());

    if (!gone && !fresh) return <p className='filesx-equal filesx:py-6 filesx:text-center filesx-soft'>{before === after ? t('equal') : t('equal_ends')}</p>;
    return (
        <div className='filesx-compare'>
            <p className='filesx:pb-2 filesx:text-sm filesx:tabular-nums filesx-soft'>{t('changed', { gone: count(gone, locale), fresh: count(fresh, locale) })}</p>
            <div className='filesx-columns' dir='ltr' role='table' aria-label={t('compare')}>
                <div className='filesx-titles' role='row'>
                    <bdi role='columnheader'>{titles[0]}</bdi>
                    <bdi role='columnheader'>{titles[1]}</bdi>
                </div>
                {parts.map((part, i) =>
                    part.same && !open.has(i) ? (
                        <button key={i} type='button' className='filesx-folded' onClick={() => setOpen(new Set(open).add(i))}>
                            <bdi>{t('same_lines', { count: count(part.pairs.length, locale) })}</bdi>
                        </button>
                    ) : (
                        <Fragment key={i}>
                            {part.pairs.map(({ left, right }, n) => (
                                <div key={n} className='filesx-pair' role='row' data-same={left === right || undefined}>
                                    <Cell row={left} side='left' source={sources[0]} />
                                    <Cell row={right} side='right' source={sources[1]} other={left !== right ? left?.text : undefined} />
                                </div>
                            ))}
                        </Fragment>
                    )
                )}
            </div>
        </div>
    );
}

function Cell({ row, side, source, other }: { row?: Row; side: 'left' | 'right'; source: Source; other?: string }) {
    const { seen, button } = useReveal(row?.text ?? '', source, row?.[side] ?? 0);
    return (
        <div className='filesx-cell' role='cell' data-kind={row?.kind ?? 'none'} data-side={side}>
            <span className='filesx-number'>{row?.[side]}</span>
            <span className='filesx-sign' aria-hidden>
                {row?.kind === 'gone' ? '-' : row?.kind === 'new' ? '+' : ''}
            </span>
            <code>
                <Veiled text={row?.text ?? ''} values={seen?.values} other={other} />
            </code>
            {button}
        </div>
    );
}
