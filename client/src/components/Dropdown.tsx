import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';

export interface DropdownOption {
  value: string;
  label: string;
  /** Small avatar or icon shown on the selected row. Other options align with its text. */
  icon?: ReactNode;
}

interface DropdownProps {
  id: string;
  value: string;
  options: DropdownOption[];
  onChange: (value: string) => void;
  disabled?: boolean;
  invalid?: boolean;
  describedBy?: string;
}

interface ListPosition {
  placement: 'bottom' | 'top';
  left: number;
  width: number;
  top?: number;
  bottom?: number;
  maxHeight: number;
}

const CLOSE_MS = 220;
const EDGE_MARGIN = 8;
const MAX_LIST_HEIGHT = 360;
const LIST_BORDER = 3;

function prefersReducedMotion(): boolean {
  return (
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/**
 * One reusable dropdown. The closed field opens into one continuous rounded card.
 * The list uses a fixed position in a portal, so the sheet never clips it.
 */
export function Dropdown({
  id,
  value,
  options,
  onChange,
  disabled = false,
  invalid = false,
  describedBy,
}: DropdownProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [rendered, setRendered] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [highlight, setHighlight] = useState(-1);
  const [position, setPosition] = useState<ListPosition | null>(null);
  const [listHeight, setListHeight] = useState(0);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const optionsRef = useRef<HTMLDivElement>(null);
  const closeTimer = useRef<number | null>(null);
  const typeBuffer = useRef({ text: '', at: 0 });

  const listId = `${id}-listbox`;
  const selected = options.find((option) => option.value === value);
  // The selected item stays in the trigger row. The list shows the other choices.
  const otherOptions = options.filter((option) => option.value !== value);
  const hasIcons = options.some((option) => option.icon);

  const place = useCallback((contentHeight: number) => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const width = Math.min(Math.max(rect.width, 128), viewportWidth - EDGE_MARGIN * 2);
    const left = Math.min(
      Math.max(rect.left, EDGE_MARGIN),
      Math.max(EDGE_MARGIN, viewportWidth - width - EDGE_MARGIN),
    );
    const below = Math.max(0, viewportHeight - rect.bottom - EDGE_MARGIN);
    const above = Math.max(0, rect.top - EDGE_MARGIN);
    const placement: 'bottom' | 'top' =
      below < Math.min(contentHeight, 180) && above > below ? 'top' : 'bottom';
    const available = placement === 'bottom' ? below : above;
    const maxHeight = Math.max(
      0,
      Math.min(available, MAX_LIST_HEIGHT, viewportHeight - EDGE_MARGIN * 2),
    );
    setPosition({
      placement,
      left,
      width,
      top: placement === 'bottom' ? rect.bottom - 1.5 : undefined,
      bottom: placement === 'top' ? viewportHeight - rect.top - 1.5 : undefined,
      maxHeight,
    });
    setListHeight(Math.min(contentHeight, maxHeight));
  }, []);

  const close = useCallback((focusTrigger: boolean) => {
    setIsOpen(false);
    setExpanded(false);
    setHighlight(-1);
    if (closeTimer.current !== null) window.clearTimeout(closeTimer.current);
    const delay = prefersReducedMotion() ? 0 : CLOSE_MS;
    closeTimer.current = window.setTimeout(() => {
      closeTimer.current = null;
      setRendered(false);
      setPosition(null);
    }, delay);
    if (focusTrigger) triggerRef.current?.focus({ preventScroll: true });
  }, []);

  const open = useCallback(
    (startIndex: number | null) => {
      if (disabled || otherOptions.length === 0) return;
      if (closeTimer.current !== null) {
        window.clearTimeout(closeTimer.current);
        closeTimer.current = null;
      }
      setHighlight(startIndex ?? -1);
      setExpanded(false);
      setRendered(true);
      setIsOpen(true);
    },
    [disabled, otherOptions.length],
  );

  // Measure the full option list, then grow the card from height 0 to its final height.
  useLayoutEffect(() => {
    if (!rendered || expanded || !isOpen) return;
    const contentHeight = (optionsRef.current?.scrollHeight ?? 0) + LIST_BORDER;
    place(contentHeight);
    const frame = window.requestAnimationFrame(() => setExpanded(true));
    return () => window.cancelAnimationFrame(frame);
  }, [rendered, expanded, isOpen, place]);

  // Keep the card attached to the field while the sheet or page scrolls.
  useEffect(() => {
    if (!isOpen) return;
    function reposition(event: Event) {
      if (event.type === 'scroll' && event.target instanceof Node && listRef.current?.contains(event.target)) {
        return;
      }
      place((optionsRef.current?.scrollHeight ?? 0) + LIST_BORDER);
    }
    window.addEventListener('resize', reposition);
    window.addEventListener('scroll', reposition, true);
    return () => {
      window.removeEventListener('resize', reposition);
      window.removeEventListener('scroll', reposition, true);
    };
  }, [isOpen, place]);

  // A press outside the field and the list closes only this dropdown.
  useEffect(() => {
    if (!isOpen) return;
    function handlePointerDown(event: PointerEvent) {
      const target = event.target instanceof Node ? event.target : null;
      if (!target) return;
      if (triggerRef.current?.contains(target)) return;
      if (listRef.current?.contains(target)) return;
      close(false);
    }
    document.addEventListener('pointerdown', handlePointerDown, true);
    return () => document.removeEventListener('pointerdown', handlePointerDown, true);
  }, [isOpen, close]);

  // Escape must close the dropdown before the sheet's own key listener sees it.
  useEffect(() => {
    const trigger = triggerRef.current;
    if (!trigger || !isOpen) return;
    function handleNativeKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      close(true);
    }
    trigger.addEventListener('keydown', handleNativeKeyDown);
    return () => trigger.removeEventListener('keydown', handleNativeKeyDown);
  }, [isOpen, close]);

  useEffect(
    () => () => {
      if (closeTimer.current !== null) window.clearTimeout(closeTimer.current);
    },
    [],
  );

  useEffect(() => {
    setHighlight(-1);
  }, [value]);

  useEffect(() => {
    if (!isOpen || highlight < 0) return;
    const active = optionsRef.current?.querySelector<HTMLElement>(`[data-index="${highlight}"]`);
    active?.scrollIntoView?.({ block: 'nearest' });
  }, [highlight, isOpen]);

  function choose(option: DropdownOption) {
    onChange(option.value);
    close(true);
  }

  function handleKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>) {
    if (disabled) return;
    const key = event.key;

    if (key === 'ArrowDown' || key === 'ArrowUp') {
      event.preventDefault();
      if (!isOpen) {
        open(key === 'ArrowDown' ? 0 : otherOptions.length - 1);
        return;
      }
      if (otherOptions.length === 0) return;
      setHighlight((current) => {
        if (current < 0) return key === 'ArrowDown' ? 0 : otherOptions.length - 1;
        const step = key === 'ArrowDown' ? 1 : -1;
        return (current + step + otherOptions.length) % otherOptions.length;
      });
      return;
    }

    if (key === 'Home' || key === 'End') {
      if (!isOpen || otherOptions.length === 0) return;
      event.preventDefault();
      setHighlight(key === 'Home' ? 0 : otherOptions.length - 1);
      return;
    }

    if (key === 'Enter' || key === ' ') {
      event.preventDefault();
      if (!isOpen) {
        open(0);
        return;
      }
      const option = highlight >= 0 ? otherOptions[highlight] : undefined;
      if (option) choose(option);
      else close(true);
      return;
    }

    if (key === 'Tab') {
      if (isOpen) close(false);
      return;
    }

    if (key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const now = Date.now();
      const buffer = now - typeBuffer.current.at > 700 ? key : typeBuffer.current.text + key;
      typeBuffer.current = { text: buffer, at: now };
      const lower = buffer.toLowerCase();
      let found = otherOptions.findIndex((option) => option.label.toLowerCase().startsWith(lower));
      if (found < 0 && buffer.length > 1) {
        found = otherOptions.findIndex((option) => option.label.toLowerCase().startsWith(key.toLowerCase()));
        typeBuffer.current.text = key;
      }
      if (found >= 0) {
        event.preventDefault();
        if (!isOpen) open(found);
        else setHighlight(found);
      }
    }
  }

  return (
    <div
      className={`dropdown${isOpen ? ' is-open' : ''}${disabled ? ' is-disabled' : ''}`}
      data-placement={position?.placement}
    >
      <button
        type="button"
        id={id}
        ref={triggerRef}
        className="dropdown-trigger"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={rendered ? listId : undefined}
        aria-activedescendant={
          isOpen && highlight >= 0 && otherOptions[highlight]
            ? `${id}-option-${highlight}`
            : undefined
        }
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        disabled={disabled}
        onClick={() => {
          if (isOpen) close(true);
          else open(-1);
        }}
        onKeyDown={handleKeyDown}
      >
        {selected?.icon && (
          <span className="dropdown-icon" aria-hidden="true">
            {selected.icon}
          </span>
        )}
        <span className="dropdown-value">{selected?.label ?? 'Choose an option'}</span>
        <svg className="dropdown-chevron" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
          <path
            d="M3 6l5 5 5-5"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>

      {rendered &&
        createPortal(
          <div
            ref={listRef}
            id={listId}
            className={`dropdown-list${expanded ? ' is-expanded' : ''}${hasIcons ? ' has-icons' : ''}`}
            data-placement={position?.placement ?? 'bottom'}
            role="listbox"
            aria-labelledby={id}
            style={{
              visibility: position ? undefined : 'hidden',
              left: position?.left ?? 0,
              width: position?.width ?? 0,
              top: position?.top,
              bottom: position?.bottom,
              maxHeight: position?.maxHeight,
              height: expanded ? listHeight : 0,
            }}
          >
            <div ref={optionsRef} className="dropdown-options">
              {otherOptions.map((option, index) => (
                <div
                  key={option.value}
                  id={`${id}-option-${index}`}
                  role="option"
                  aria-selected="false"
                  data-index={index}
                  className={`dropdown-option${highlight === index ? ' is-active' : ''}`}
                  style={{ '--option-index': index } as CSSProperties}
                  onPointerEnter={(event) => {
                    if (event.pointerType !== 'touch') setHighlight(index);
                  }}
                  onPointerDown={(event) => event.preventDefault()}
                  onClick={() => choose(option)}
                >
                  {option.label}
                </div>
              ))}
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
