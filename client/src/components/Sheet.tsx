import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

interface SheetProps {
  open: boolean;
  titleId: string;
  title: string;
  onClose: () => void;
  closeDisabled?: boolean;
  initialFocusId?: string;
  fallbackFocusId?: string;
  children: ReactNode;
}

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Modal sheet: a bottom sheet on phones and a side panel on wide screens.
 * It keeps keyboard focus inside, closes with Escape and returns focus on close.
 */
export function Sheet({
  open,
  titleId,
  title,
  onClose,
  closeDisabled = false,
  initialFocusId,
  fallbackFocusId,
  children,
}: SheetProps) {
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const panel = panelRef.current;
    if (!panel) return;

    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const bodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const initial =
      (initialFocusId ? panel.querySelector<HTMLElement>(`#${initialFocusId}`) : null) ??
      panel.querySelector<HTMLElement>(FOCUSABLE) ??
      panel;
    initial.focus({ preventScroll: true });

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        if (!closeDisabled) onClose();
        return;
      }
      if (event.key !== 'Tab') return;
      const focusable = Array.from(panel!.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (item) => item.offsetParent !== null || item === document.activeElement,
      );
      if (focusable.length === 0) {
        event.preventDefault();
        panel!.focus();
        return;
      }
      const first = focusable[0]!;
      const last = focusable[focusable.length - 1]!;
      const active = document.activeElement;
      if (event.shiftKey) {
        if (active === first || !panel!.contains(active)) {
          event.preventDefault();
          last.focus();
        }
      } else if (active === last || !panel!.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    }

    panel.addEventListener('keydown', handleKeyDown);

    return () => {
      panel.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = bodyOverflow;
      requestAnimationFrame(() => {
        if (previous?.isConnected) {
          previous.focus({ preventScroll: true });
        } else if (fallbackFocusId) {
          document.getElementById(fallbackFocusId)?.focus({ preventScroll: true });
        }
      });
    };
  }, [open, closeDisabled, initialFocusId, fallbackFocusId, onClose]);

  if (!open) return null;

  return createPortal(
    <div className="sheet-layer">
      <div
        className="sheet-backdrop"
        aria-hidden="true"
        onClick={() => {
          if (!closeDisabled) onClose();
        }}
      />
      <div
        className="sheet-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        ref={panelRef}
        tabIndex={-1}
      >
        <span className="sheet-grab" aria-hidden="true" />
        <div className="sheet-head">
          <h2 id={titleId} className="sheet-title">
            {title}
          </h2>
          <button
            type="button"
            className="text-button sheet-close"
            onClick={onClose}
            disabled={closeDisabled}
          >
            Close
          </button>
        </div>
        <div className="sheet-body">{children}</div>
      </div>
    </div>,
    document.body,
  );
}
