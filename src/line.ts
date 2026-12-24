/**
 * Brings a line of the panel's editor into view and puts the cursor there. The panel offers no way to do it, so this
 * uses only what is on the page: the line numbers beside the text, and the selection of the browser. The editor draws
 * only the lines that are visible, so it is found by scrolling near it and looking again.
 */
export function toLine(root: HTMLElement, wanted: number): () => void {
    let tries = 0;
    let frame = 0;
    let calm = 0;
    let short = 0;
    const step = () => {
        // The editor itself is loaded later than the page.
        if (++tries > 1800) return;
        const scroller = root.querySelector<HTMLElement>('.cm-scroller');
        const content = root.querySelector<HTMLElement>('.cm-content');
        const numbers = [...root.querySelectorAll<HTMLElement>('.cm-lineNumbers .cm-gutterElement')].filter((one) => one.offsetHeight > 0 && getComputedStyle(one).visibility !== 'hidden');
        const first = Number(numbers[0]?.textContent);
        const last = Number(numbers.at(-1)?.textContent);
        if (!scroller || !content || !first || !last) {
            frame = requestAnimationFrame(step);
            return;
        }
        const height = numbers[0].offsetHeight || 20;
        const atEnd = wanted > last && scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2;
        // The editor stands there empty until the text has come. Only a file that stays this short is taken as too short.
        short = atEnd ? short + 1 : 0;
        const row = numbers.find((one) => Number(one.textContent) === wanted) ?? (short > 180 ? numbers.at(-1) : undefined);
        if (!row && atEnd) {
            frame = requestAnimationFrame(step);
            return;
        }
        if (!row) {
            scroller.scrollTop += (wanted - (wanted < first ? first : last)) * height + (wanted < first ? -1 : 1) * scroller.clientHeight * 0.3;
            frame = requestAnimationFrame(step);
            return;
        }
        const away = row.getBoundingClientRect().top - scroller.getBoundingClientRect().top - scroller.clientHeight * 0.35;
        const before = scroller.scrollTop;
        if (Math.abs(away) > height) scroller.scrollTop += away;
        // Heights are guesses until lines are drawn: only when nothing moves any more it is there.
        if (Math.abs(scroller.scrollTop - before) > 1 || ++calm < 3) {
            frame = requestAnimationFrame(step);
            return;
        }
        const middle = row.getBoundingClientRect().top + 4;
        const text = [...content.querySelectorAll<HTMLElement>('.cm-line')].find((one) => {
            const place = one.getBoundingClientRect();
            return place.top <= middle && place.bottom > middle;
        });
        if (!text) return;
        content.focus({ preventScroll: true });
        const range = document.createRange();
        range.selectNodeContents(text);
        range.collapse(true);
        const selection = document.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
        text.animate?.([{ backgroundColor: 'var(--editor-search-match)' }, { backgroundColor: 'transparent' }], matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : { duration: 1200, easing: 'ease-out' });
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
}
