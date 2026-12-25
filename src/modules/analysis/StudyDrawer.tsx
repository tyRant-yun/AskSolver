import { useProductLocale } from "../../i18n/product-locale";
import { useEffect, useRef, type ReactNode } from "react";
export function StudyDrawer({
  open,
  onClose,
  title,
  children,
  headerActions,
  surface,
  label = title,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  label?: string;
  surface?: "study-library";
  children: ReactNode;
  headerActions?: ReactNode;
}) {
  const { locale, t } = useProductLocale();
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
      data-surface={surface}
      aria-label={label}
      onCancel={(e) => {
        // Escape in a nested dialog (e.g. AI access) dismisses only that dialog.
        if (e.target !== e.currentTarget) return;
        e.preventDefault();
        onClose();
      }}
    >
      <header>
        <h2>{title}</h2>
        <div className="study-drawer-actions">
          {headerActions}
          <button autoFocus onClick={onClose}>
            {t("close")}{locale === "en" ? ": " : ""}{title}
          </button>
        </div>
      </header>
      {open && children}
    </dialog>
  );
}
