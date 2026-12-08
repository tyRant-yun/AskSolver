import { useEffect, useRef, type ReactNode } from "react";
export function StudyDrawer({
  open,
  onClose,
  title,
  children,
  label = title,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  label?: string;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const element = dialog.current;
    if (open) {
      returnFocus.current =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
      element?.showModal();
    } else if (element?.open) {
      element.close();
      returnFocus.current?.focus();
    }
    return () => {
      element?.close();
    };
  }, [open]);
  return (
    <dialog
      ref={dialog}
      className="study-drawer"
      aria-label={label}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <header>
        <h2>{title}</h2>
        <button autoFocus onClick={onClose}>
          关闭{title}
        </button>
      </header>
      {children}
    </dialog>
  );
}
