import { useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type Ref } from 'react';
import { colour } from './colours';
import { shownRows } from './rows';

const LINE = 20;
export interface PlainHandle {
    read: () => string;
    toLine: (line: number) => void;
}

/**
 * The editor of the second place. The panel has one editor for one file and gives it to nobody else, so this one is our own: a text field of
 * the browser with line numbers and colours behind it. Only the lines that are seen are drawn.
 */
export default function Plain({ ref, name, first, readOnly, label, onChange, onSave }: { ref?: Ref<PlainHandle>; name: string; first: string; readOnly: boolean; label: string; onChange: (text: string) => void; onSave: () => void }) {
    const field = useRef<HTMLTextAreaElement>(null);
    const [text, setText] = useState(first);
    const [place, setPlace] = useState({ top: 0, left: 0 });
    const [height, setHeight] = useState(480);
    const lines = useMemo(() => text.split('\n'), [text]);
    useImperativeHandle(ref, () => ({
        read: () => field.current?.value ?? first,
        toLine: (line) => {
            const element = field.current;
            if (!element) return;
            const all = element.value.split('\n');
            const from = all.slice(0, line - 1).reduce((sum, one) => sum + one.length + 1, 0);
            element.focus();
            element.setSelectionRange(from, from + (all[line - 1]?.length ?? 0));
            element.scrollTop = Math.max(0, (line - 4) * LINE);
        },
    }));
    useLayoutEffect(() => {
        if (field.current) field.current.scrollTop = 0;
    }, []);
    useEffect(() => {
        if (!field.current) return;
        const watch = new ResizeObserver(([one]) => setHeight(one.contentRect.height));
        watch.observe(field.current);
        return () => watch.disconnect();
    }, []);
    const press = (event: KeyboardEvent<HTMLTextAreaElement>) => {
        // By the place of the key, so that it works on an Arabic or Russian keyboard, too.
        if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.code === 'KeyS') {
            event.preventDefault();
            onSave();
        } else if (event.key === 'Enter' && !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.nativeEvent.isComposing && !readOnly) {
            const { value, selectionStart } = event.currentTarget;
            const indent = /^[ \t]*/.exec(value.slice(value.lastIndexOf('\n', selectionStart - 1) + 1, selectionStart))?.[0] ?? '';
            // The only way to write that the browser can undo.
            if (indent && document.execCommand('insertText', false, `\n${indent}`)) event.preventDefault();
        }
    };
    const [from, to] = shownRows(place.top, height, LINE, lines.length, 4);
    const digits = Math.max(3, String(lines.length).length);
    return (
        <div className='filesx-plain-editor' dir='ltr' style={{ '--filesx-digits': `${digits}ch` } as React.CSSProperties}>
            <div className='filesx-plain-numbers' aria-hidden>
                <div style={{ transform: `translateY(${from * LINE - place.top}px)` }}>
                    {lines.slice(from, to).map((_, i) => (
                        <span key={from + i}>{from + i + 1}</span>
                    ))}
                </div>
            </div>
            <div className='filesx-plain-body'>
                <pre aria-hidden style={{ transform: `translate(${-place.left}px, ${from * LINE - place.top}px)` }}>
                    {lines.slice(from, to).map((line, i) => (
                        <div key={from + i}>
                            {colour(line, name).map(([piece, kind], n) => (kind ? <span key={n} data-kind={kind}>{piece}</span> : piece))}
                            {'\n'}
                        </div>
                    ))}
                </pre>
                <textarea
                    ref={field}
                    defaultValue={first}
                    aria-label={label}
                    readOnly={readOnly}
                    wrap='off'
                    spellCheck={false}
                    autoCapitalize='off'
                    autoComplete='off'
                    onScroll={(event) => setPlace({ top: event.currentTarget.scrollTop, left: event.currentTarget.scrollLeft })}
                    onKeyDown={press}
                    onChange={(event) => {
                        setText(event.target.value);
                        onChange(event.target.value);
                    }}
                />
            </div>
        </div>
    );
}
