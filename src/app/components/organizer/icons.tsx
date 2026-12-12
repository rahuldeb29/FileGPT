import type { SVGProps } from "react";

type P = SVGProps<SVGSVGElement> & { size?: number };

const base = ({ size = 18, ...rest }: P): SVGProps<SVGSVGElement> => ({
  width: size,
  height: size,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.7,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  "aria-hidden": true,
  focusable: false,
  ...rest,
});

export const UndoIcon = (p: P) => (
  <svg {...base(p)}>
    <path d="M9 14 4 9l5-5" />
    <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
  </svg>
);
export const RedoIcon = (p: P) => (
  <svg {...base(p)}>
    <path d="m15 14 5-5-5-5" />
    <path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13" />
  </svg>
);
export const TrashIcon = (p: P) => (
  <svg {...base(p)}>
    <path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" />
  </svg>
);
export const CopyIcon = (p: P) => (
  <svg {...base(p)}>
    <rect x="8" y="8" width="12" height="12" rx="2" />
    <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
  </svg>
);
export const RotateCwIcon = (p: P) => (
  <svg {...base(p)}>
    <path d="M20 4v5h-5" />
    <path d="M20 9a8 8 0 1 0 1 6" />
  </svg>
);
export const RotateCcwIcon = (p: P) => (
  <svg {...base(p)}>
    <path d="M4 4v5h5" />
    <path d="M4 9a8 8 0 1 1-1 6" />
  </svg>
);
export const EyeIcon = (p: P) => (
  <svg {...base(p)}>
    <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
    <circle cx="12" cy="12" r="3" />
  </svg>
);
export const DotsIcon = (p: P) => (
  <svg {...base(p)} strokeWidth={2.6}>
    <path d="M12 5h.01M12 12h.01M12 19h.01" />
  </svg>
);
export const GridIcon = (p: P) => (
  <svg {...base(p)}>
    <rect x="4" y="4" width="6.5" height="6.5" rx="1.2" />
    <rect x="13.5" y="4" width="6.5" height="6.5" rx="1.2" />
    <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.2" />
    <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.2" />
  </svg>
);
export const SelectIcon = (p: P) => (
  <svg {...base(p)}>
    <rect x="4" y="4" width="16" height="16" rx="3" />
    <path d="m8.5 12 2.5 2.5 4.5-5" />
  </svg>
);
export const MoveIcon = (p: P) => (
  <svg {...base(p)}>
    <path d="M4 12h12m0 0-4-4m4 4-4 4M20 5v14" />
  </svg>
);
export const FilterIcon = (p: P) => (
  <svg {...base(p)}>
    <path d="M4 5h16l-6 7.5V19l-4 1.5v-8L4 5Z" />
  </svg>
);
export const BlankIcon = (p: P) => (
  <svg {...base(p)}>
    <path d="M7 3h7l5 5v13H7V3Z" />
    <path d="M14 3v5h5M12 12v6M9 15h6" />
  </svg>
);
export const ImportIcon = (p: P) => (
  <svg {...base(p)}>
    <path d="M12 3v11m0 0-4-4m4 4 4-4" />
    <path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" />
  </svg>
);
export const ReplaceIcon = (p: P) => (
  <svg {...base(p)}>
    <path d="M4 8h12l-3-3M20 16H8l3 3" />
  </svg>
);
export const ExtractIcon = (p: P) => (
  <svg {...base(p)}>
    <path d="M14 3H7v18h10V9" />
    <path d="M14 3l3 3m0 0h4m-4 0v4M10 13h4M10 17h4" />
  </svg>
);
export const ChevronLeftIcon = (p: P) => (
  <svg {...base(p)}>
    <path d="m15 5-7 7 7 7" />
  </svg>
);
export const ChevronRightIcon = (p: P) => (
  <svg {...base(p)}>
    <path d="m9 5 7 7-7 7" />
  </svg>
);
export const ToStartIcon = (p: P) => (
  <svg {...base(p)}>
    <path d="M5 4v16M19 12H9m0 0 4-4m-4 4 4 4" />
  </svg>
);
export const ToEndIcon = (p: P) => (
  <svg {...base(p)}>
    <path d="M19 4v16M5 12h10m0 0-4-4m4 4-4 4" />
  </svg>
);
export const ZoomInIcon = (p: P) => (
  <svg {...base(p)}>
    <circle cx="11" cy="11" r="6.5" />
    <path d="m20 20-4.2-4.2M11 8v6M8 11h6" />
  </svg>
);
export const ZoomOutIcon = (p: P) => (
  <svg {...base(p)}>
    <circle cx="11" cy="11" r="6.5" />
    <path d="m20 20-4.2-4.2M8 11h6" />
  </svg>
);
export const LayersIcon = (p: P) => (
  <svg {...base(p)}>
    <path d="m12 3 9 5-9 5-9-5 9-5Z" />
    <path d="m3 13 9 5 9-5" />
  </svg>
);
export const CloseIcon = (p: P) => (
  <svg {...base(p)}>
    <path d="M6 6l12 12M18 6 6 18" />
  </svg>
);
