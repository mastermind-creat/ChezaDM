import { useEffect, useState } from 'react';

/**
 * Pixels of on-screen keyboard overlapping the bottom of the layout viewport.
 *
 * Chrome on Android honours `interactive-widget=resizes-content` (see index.html), so the
 * layout viewport shrinks and this stays 0. iOS Safari ignores that hint and floats the
 * keyboard over the page, which used to leave the composer hidden underneath it.
 *
 * Only reports a value while a text field has focus, so pinch-zooming the chat does not
 * push the composer around.
 */
export function useKeyboardInset(): number {
  const [inset, setInset] = useState(0);

  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;

    const read = () => {
      const active = document.activeElement as HTMLElement | null;
      const typing =
        !!active &&
        (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.isContentEditable);

      if (!typing) {
        setInset(0);
        return;
      }

      const overlap = window.innerHeight - viewport.height - viewport.offsetTop;
      setInset(overlap > 80 ? Math.round(overlap) : 0);
    };

    const readSoon = () => window.requestAnimationFrame(read);

    read();
    viewport.addEventListener('resize', read);
    viewport.addEventListener('scroll', read);
    document.addEventListener('focusin', readSoon);
    document.addEventListener('focusout', readSoon);

    return () => {
      viewport.removeEventListener('resize', read);
      viewport.removeEventListener('scroll', read);
      document.removeEventListener('focusin', readSoon);
      document.removeEventListener('focusout', readSoon);
    };
  }, []);

  return inset;
}
