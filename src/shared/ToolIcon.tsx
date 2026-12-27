// Tool glyphs use the control's currentColor and keep their labels accessible.
const strokes = {
  open: "M2.5 15.5V4.7A1.2 1.2 0 0 1 3.7 3.5H8l2 2h6.3a1.2 1.2 0 0 1 1.2 1.2v1.8M2.5 15.5l2-7h14l-1.8 6.6a1.2 1.2 0 0 1-1.2.9H3.6a1.1 1.1 0 0 1-1.1-.5Z",
  add: "M10 3.5v13M3.5 10h13",
  history: "M2.5 4v4.5H7M3 8a7 7 0 1 1 1 6M10 6v4l3 2",
  swap: "M2.5 6.5h15l-3.5-3.4M17.5 13.5h-15l3.5 3.4",
  template: "M2.5 3h6v6h-6zM11.5 3h6v6h-6zM2.5 12h6v5h-6zM11.5 12h6v5h-6z",
  save: "M3 3h10.5L17 6.5V17H3zM6.5 3v5h6V3M6.5 17v-5.5h7V17",
  back: "M8 4l-6 6 6 6M2.5 10h15",
  bookmark: "M5 3h10v14l-5-3.5L5 17z",
};

export function ToolIcon({ name, size = 16 }: {
  name: keyof typeof strokes;
  size?: number;
}) {
  return (
    <svg aria-hidden="true" focusable="false" width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d={strokes[name]} />
    </svg>
  );
}
