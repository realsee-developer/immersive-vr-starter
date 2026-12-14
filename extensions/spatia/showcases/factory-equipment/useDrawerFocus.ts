import { useEffect, useRef, type RefObject } from 'react';

// Keep the callback current without reopening the dialog on each record edit.
export function useDrawerFocus(root: RefObject<HTMLElement>, open: boolean, onClose: () => void, restore: () => void) {
  const restoreFocus = useRef(restore);
  restoreFocus.current = restore;
  useEffect(() => {
    const element = root.current;
    if (!open || !element) return;
    const controls = () => [...element.querySelectorAll<HTMLElement>(':is(button, input, textarea, select, summary, [tabindex="0"]):not(:disabled)')]
      .filter(control => !control.closest('details:not([open])') || control.tagName === 'SUMMARY');
    const focusFirst = () => (controls()[0] ?? element).focus();
    focusFirst();
    const keydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); onClose(); }
      if (event.key !== 'Tab') return;
      const items = controls(), first = items[0], last = items.at(-1);
      if (!first || !last) { event.preventDefault(); element.focus(); }
      else if (event.shiftKey && (document.activeElement === first || document.activeElement === element)) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    const focusin = (event: FocusEvent) => {
      if (event.target instanceof Node && !element.contains(event.target)) focusFirst();
    };
    document.addEventListener('keydown', keydown);
    document.addEventListener('focusin', focusin);
    return () => {
      document.removeEventListener('keydown', keydown);
      document.removeEventListener('focusin', focusin);
      restoreFocus.current();
    };
  }, [open, onClose, root]);
}
