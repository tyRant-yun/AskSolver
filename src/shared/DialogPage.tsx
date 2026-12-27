import {
  createContext,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
  type KeyboardEventHandler,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import "./dialog-page.css";

type Page = { title: string; back: () => void };
type Host = { enter: (page: Page) => HTMLDialogElement; leave: () => void };
const Parent = createContext<Host | null>(null);

/** Keep one native focus trap. The previous screen stays mounted while a
 * secondary task takes its place, including controls with unsaved edits. */
export function DialogHost({
  ref,
  children,
  onCancel,
  ...props
}: ComponentPropsWithoutRef<"dialog"> & {
  ref: RefObject<HTMLDialogElement | null>;
}) {
  const [page, setPage] = useState<Page>();
  const saved = useRef<{
    trigger: HTMLElement | null;
    top: number;
    left: number;
  } | null>(null);
  const host = useMemo<Host>(
    () => ({
      enter(next) {
        const dialog = ref.current!;
        const active = document.activeElement;
        saved.current = {
          trigger:
            active instanceof HTMLElement && dialog.contains(active)
              ? active
              : null,
          top: dialog.scrollTop,
          left: dialog.scrollLeft,
        };
        setPage(next);
        return dialog;
      },
      leave: () => setPage(undefined),
    }),
    [ref],
  );

  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog || !saved.current) return;
    if (page) {
      dialog.scrollTo(0, 0);
      const panel = dialog.querySelector<HTMLElement>(
        ":scope > [data-dialog-page]",
      );
      (
        panel?.querySelector<HTMLElement>("header button:enabled") ?? panel
      )?.focus({ preventScroll: true });
    } else {
      const { trigger, top, left } = saved.current;
      saved.current = null;
      dialog.scrollTo(left, top);
      if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    }
  }, [page, ref]);

  return (
    <dialog
      {...props}
      ref={ref}
      data-subpage={page ? "" : undefined}
      aria-label={page?.title ?? props["aria-label"]}
      aria-labelledby={page ? undefined : props["aria-labelledby"]}
      onCancel={(event) => {
        if (!page) return onCancel?.(event);
        event.preventDefault();
        event.stopPropagation();
        page.back();
      }}
    >
      <Parent.Provider value={host}>{children}</Parent.Provider>
    </dialog>
  );
}

/** A guide or editor can also be opened directly from the workspace. */
export function DialogPage({
  title,
  onBack,
  className,
  children,
  onKeyDown,
}: {
  title: string;
  onBack: () => void;
  className: string;
  children: ReactNode;
  onKeyDown?: KeyboardEventHandler<HTMLElement>;
}) {
  const host = useContext(Parent);
  const [target, setTarget] = useState<HTMLDialogElement>();
  const own = useRef<HTMLDialogElement>(null);
  const back = useRef(onBack);
  useLayoutEffect(() => {
    back.current = onBack;
  }, [onBack]);
  useLayoutEffect(() => {
    if (host) {
      setTarget(host.enter({ title, back: () => back.current() }));
      return host.leave;
    }
    const dialog = own.current!;
    dialog.showModal();
    return () => dialog.close();
  }, [host, title]);

  const keys: KeyboardEventHandler<HTMLElement> = (event) => {
    event.stopPropagation();
    onKeyDown?.(event);
  };
  if (host) {
    return target
      ? createPortal(
          <div
            data-dialog-page=""
            className={className}
            tabIndex={-1}
            onKeyDown={keys}
          >
            {children}
          </div>,
          target,
        )
      : null;
  }
  return createPortal(
    <dialog
      className={className}
      ref={own}
      aria-label={title}
      onKeyDown={keys}
      onCancel={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onBack();
      }}
    >
      {children}
    </dialog>,
    document.body,
  );
}
