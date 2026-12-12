"use client";

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";

export type MenuEntry =
  | {
      readonly label: string;
      readonly icon?: ReactNode;
      readonly onSelect: () => void;
      readonly danger?: boolean;
      readonly disabled?: boolean;
      readonly testid?: string;
    }
  | "separator";

/**
 * Accessible action menu. Desktop: a popover at the cursor or beside its button, kept inside
 * the viewport. Phones (< 640px): a bottom sheet with large targets. Arrow keys, Home/End,
 * Escape and Tab work; focus returns to the opener on close.
 */
export function Menu({
  entries,
  anchor,
  title,
  onClose,
  returnFocus,
  testid = "org-menu",
}: {
  entries: readonly MenuEntry[];
  anchor: { x: number; y: number } | HTMLElement;
  title: string;
  onClose(): void;
  returnFocus?: HTMLElement | null;
  testid?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [sheet] = useState(
    () =>
      typeof window !== "undefined" &&
      window.matchMedia("(max-width: 639px)").matches,
  );
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const opener = useRef<HTMLElement | null>(
    returnFocus ??
      (anchor instanceof HTMLElement
        ? anchor
        : (document.activeElement as HTMLElement | null)),
  );

  useLayoutEffect(() => {
    if (sheet || !ref.current) return;
    const m = ref.current.getBoundingClientRect();
    let x: number;
    let y: number;
    if (anchor instanceof HTMLElement) {
      const r = anchor.getBoundingClientRect();
      x = r.right - m.width;
      y = r.bottom + 4;
      if (y + m.height > window.innerHeight - 8) y = r.top - m.height - 4;
    } else {
      x = anchor.x;
      y = anchor.y;
      if (y + m.height > window.innerHeight - 8) y = anchor.y - m.height;
    }
    setPos({
      left: Math.max(8, Math.min(x, window.innerWidth - m.width - 8)),
      top: Math.max(8, Math.min(y, window.innerHeight - m.height - 8)),
    });
  }, [anchor, sheet]);

  useEffect(() => {
    const first = ref.current?.querySelector<HTMLElement>(
      '[role="menuitem"]:not([disabled])',
    );
    first?.focus({ preventScroll: true });
    const outside = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) close();
    };
    const onScroll = () => !sheet && close();
    document.addEventListener("pointerdown", outside, true);
    window.addEventListener("resize", close);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", onScroll);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function close() {
    onClose();
    const o = opener.current;
    if (o?.isConnected) o.focus({ preventScroll: true });
  }

  const onKey = (e: KeyboardEvent) => {
    const items = [
      ...(ref.current?.querySelectorAll<HTMLElement>(
        '[role="menuitem"]:not([disabled])',
      ) ?? []),
    ];
    const i = items.indexOf(document.activeElement as HTMLElement);
    const go = (n: number) => {
      e.preventDefault();
      items[(n + items.length) % items.length]?.focus();
    };
    if (e.key === "ArrowDown") go(i + 1);
    else if (e.key === "ArrowUp") go(i - 1);
    else if (e.key === "Home") go(0);
    else if (e.key === "End") go(items.length - 1);
    else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close();
    } else if (e.key === "Tab") {
      e.preventDefault();
      close();
    }
  };

  const list = (
    <div
      ref={ref}
      role="menu"
      aria-label={title}
      data-testid={testid}
      onKeyDown={onKey}
      onContextMenu={(e) => e.preventDefault()}
      className={
        sheet
          ? "fixed inset-x-0 bottom-0 z-[70] max-h-[80dvh] overflow-y-auto rounded-t-2xl border-t border-line bg-surface px-2 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-lift animate-fade"
          : "fixed z-[70] max-h-[min(32rem,calc(100dvh-1rem))] w-64 overflow-y-auto rounded-xl border border-line bg-surface p-1.5 shadow-lift"
      }
      style={
        sheet
          ? undefined
          : {
              left: pos?.left ?? -9999,
              top: pos?.top ?? -9999,
              visibility: pos ? "visible" : "hidden",
            }
      }
    >
      {sheet && (
        <div className="flex items-center justify-between px-3 pt-1 pb-2">
          <p className="truncate text-sm font-semibold text-ink">{title}</p>
          <span className="h-1 w-10 rounded-full bg-line-strong" aria-hidden />
        </div>
      )}
      {entries.map((e, i) =>
        e === "separator" ? (
          <hr key={`s${i}`} className="my-1 border-line" />
        ) : (
          <button
            key={e.label}
            type="button"
            role="menuitem"
            disabled={e.disabled}
            data-testid={e.testid}
            onClick={() => {
              close();
              e.onSelect();
            }}
            className={`flex w-full items-center gap-3 rounded-lg px-3 text-left text-sm transition-colors disabled:opacity-40 ${sheet ? "h-12" : "h-9"} ${e.danger ? "text-bad hover:bg-bad-soft focus-visible:bg-bad-soft" : "text-ink-soft hover:bg-paper hover:text-ink focus-visible:bg-paper"} focus-visible:outline-none`}
          >
            <span className="flex w-5 shrink-0 justify-center" aria-hidden>
              {e.icon}
            </span>
            {e.label}
          </button>
        ),
      )}
    </div>
  );

  return sheet ? (
    <>
      <div className="fixed inset-0 z-[69] bg-ink/30" aria-hidden />
      {list}
    </>
  ) : (
    list
  );
}
