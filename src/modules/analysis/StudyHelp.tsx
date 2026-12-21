import { useId, type ReactNode } from "react";
export function StudyHelp({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <>
      <button
        type="button"
        className="study-help-button"
        popoverTarget={id}
        aria-label={label}
        title={label}
        onClick={({ currentTarget }) => {
          const box = currentTarget.getBoundingClientRect();
          const panel = document.getElementById(id);
          if (panel) {
            panel.style.left =
              Math.max(8, Math.min(innerWidth - 336, box.left - 12)) + "px";
            panel.style.top =
              Math.min(innerHeight - 220, box.bottom + 6) + "px";
          }
        }}
      >
        ?
      </button>
      <div popover="auto" role="note" id={id} className="study-help-pop">
        <strong>{label}</strong>
        {children}
      </div>
    </>
  );
}
