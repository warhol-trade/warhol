/**
 * One authored icon set. 24x24 grid, stroke-based, round caps and joins.
 * Never mix in another library, never substitute a unicode glyph.
 */
import type { SVGProps } from "react";

type IconProps = SVGProps<SVGSVGElement> & { size?: number };

function Icon({ size = 20, children, strokeWidth = 1.7, ...rest }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...rest}
    >
      {children}
    </svg>
  );
}

export const ArrowRight = (p: IconProps) => (
  <Icon {...p}><path d="M5 12h13M12.5 6l6 6-6 6" /></Icon>
);
export const ArrowUpRight = (p: IconProps) => (
  <Icon {...p}><path d="M7 17 17 7M8 7h9v9" /></Icon>
);
export const ChevronDown = (p: IconProps) => (
  <Icon {...p}><path d="m6 9.5 6 6 6-6" /></Icon>
);
export const ChevronLeft = (p: IconProps) => (
  <Icon {...p}><path d="m14.5 6-6 6 6 6" /></Icon>
);
export const Plus = (p: IconProps) => (
  <Icon {...p}><path d="M12 5.5v13M5.5 12h13" /></Icon>
);
export const Minus = (p: IconProps) => (
  <Icon {...p}><path d="M5.5 12h13" /></Icon>
);
export const Check = (p: IconProps) => (
  <Icon {...p}><path d="m4.5 12.5 5 5 10-11" /></Icon>
);
export const Close = (p: IconProps) => (
  <Icon {...p}><path d="M6 6l12 12M18 6 6 18" /></Icon>
);
export const CopyIcon = (p: IconProps) => (
  <Icon {...p}>
    <rect x="9" y="9" width="11" height="11" rx="2.5" />
    <path d="M15 6.5A2.5 2.5 0 0 0 12.5 4h-6A2.5 2.5 0 0 0 4 6.5v6A2.5 2.5 0 0 0 6.5 15" />
  </Icon>
);
export const Home = (p: IconProps) => (
  <Icon {...p}><path d="M4.5 10.5 12 4l7.5 6.5V20a1 1 0 0 1-1 1h-4.5v-6h-4v6H5.5a1 1 0 0 1-1-1v-9.5Z" /></Icon>
);
export const Compass = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="12" cy="12" r="8.75" />
    <path d="m15.5 8.5-2 5-5 2 2-5 5-2Z" />
  </Icon>
);
export const Wallet = (p: IconProps) => (
  <Icon {...p}>
    <rect x="3" y="6" width="18" height="13" rx="3" />
    <path d="M3 10h18M16 14.5h1.8" />
  </Icon>
);
export const Person = (p: IconProps) => (
  <Icon {...p}><circle cx="12" cy="8.5" r="3.9" /><path d="M4.6 20.5c0-3.6 3.4-5.7 7.4-5.7s7.4 2.1 7.4 5.7" /></Icon>
);
export const Search = (p: IconProps) => (
  <Icon {...p}><circle cx="11" cy="11" r="6.75" /><path d="m16 16 4.5 4.5" /></Icon>
);
export const Heart = (p: IconProps) => (
  <Icon {...p}><path d="M12 20s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 7.4 4.3 4.3 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10Z" /></Icon>
);
export const Bubble = (p: IconProps) => (
  <Icon {...p}><path d="M12 19.5c4.7 0 8.5-3.2 8.5-7.25S16.7 5 12 5 3.5 8.2 3.5 12.25c0 1.9.85 3.65 2.25 4.95L5 20.5l3.4-1.5c1.1.32 2.3.5 3.6.5Z" /></Icon>
);
export const Bookmark = (p: IconProps) => (
  <Icon {...p}><path d="M7 4.5h10a.5.5 0 0 1 .5.5v15l-6-4-6 4V5a.5.5 0 0 1 .5-.5Z" /></Icon>
);
export const Send = (p: IconProps) => (
  <Icon {...p}>
    <path d="M20.5 3.5 3.5 10l7 3.5 3.5 7 6.5-17Z" />
    <path d="m10.5 13.5 10-10" />
  </Icon>
);
export const Lock = (p: IconProps) => (
  <Icon {...p}><rect x="4.5" y="10.5" width="15" height="9.5" rx="2.5" /><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" /></Icon>
);
export const Radar = (p: IconProps) => (
  <Icon {...p}><circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="12" r="4.5" /><path d="M12 12 18 6" /></Icon>
);
export const Box = (p: IconProps) => (
  <Icon {...p}>
    <path d="m12 3 8 4v10l-8 4-8-4V7l8-4Z" />
    <path d="m4 7 8 4 8-4M12 11v10" />
  </Icon>
);
export const Menu = (p: IconProps) => (
  <Icon {...p}><path d="M4 7h16M4 12h16M4 17h16" /></Icon>
);
export const Sun = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="12" cy="12" r="4" />
    <path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4" />
  </Icon>
);
export const Moon = (p: IconProps) => (
  <Icon {...p}><path d="M20 14.2A8.2 8.2 0 0 1 9.8 4a8.2 8.2 0 1 0 10.2 10.2Z" /></Icon>
);
export const Layers = (p: IconProps) => (
  <Icon {...p}><path d="m12 3.5 8.5 4.75L12 13 3.5 8.25 12 3.5Z" /><path d="m4.5 12.5 7.5 4.2 7.5-4.2" /></Icon>
);
export const AppleLogo = ({ size = 18, ...rest }: IconProps) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false" {...rest}>
    <path
      fill="currentColor"
      d="M16.7 12.9c0-2.1 1.7-3.1 1.8-3.2-1-1.4-2.5-1.6-3-1.6-1.3-.1-2.5.8-3.2.8-.7 0-1.7-.8-2.8-.7-1.4 0-2.8.8-3.5 2.1-1.5 2.6-.4 6.5 1.1 8.6.7 1 1.6 2.2 2.7 2.1 1.1 0 1.5-.7 2.8-.7s1.7.7 2.8.7c1.2 0 1.9-1 2.6-2.1.8-1.2 1.2-2.4 1.2-2.4s-2.4-1-2.5-3.6ZM14.6 6.6c.6-.7 1-1.7.9-2.7-.9 0-1.9.6-2.5 1.3-.6.6-1 1.6-.9 2.6 1 .1 2-.5 2.5-1.2Z"
    />
  </svg>
);
export const GoogleLogo = ({ size = 16, ...rest }: IconProps) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false" {...rest}>
    <path
      fill="currentColor"
      d="M21.6 12.2c0-.7-.1-1.4-.2-2H12v3.9h5.4a4.6 4.6 0 0 1-2 3v2.5h3.2c1.9-1.7 3-4.3 3-7.4Z"
      opacity=".9"
    />
    <path
      fill="currentColor"
      d="M12 22c2.7 0 5-.9 6.6-2.4l-3.2-2.5c-.9.6-2 1-3.4 1-2.6 0-4.8-1.8-5.6-4.1H3.1v2.6A10 10 0 0 0 12 22Z"
      opacity=".7"
    />
    <path
      fill="currentColor"
      d="M6.4 14a6 6 0 0 1 0-3.9V7.5H3.1a10 10 0 0 0 0 9l3.3-2.5Z"
      opacity=".5"
    />
    <path
      fill="currentColor"
      d="M12 6c1.5 0 2.8.5 3.8 1.5L18.6 5A10 10 0 0 0 3.1 7.5l3.3 2.6C7.2 7.8 9.4 6 12 6Z"
      opacity=".8"
    />
  </svg>
);
export const Mail = (p: IconProps) => (
  <Icon {...p}><rect x="3" y="5.5" width="18" height="13" rx="2.5" /><path d="m4 7.5 8 6 8-6" /></Icon>
);
export const Laurel = ({ size = 16, flip = false, ...rest }: IconProps & { flip?: boolean }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.6}
    strokeLinecap="round"
    aria-hidden="true"
    style={flip ? { transform: "scaleX(-1)" } : undefined}
    {...rest}
  >
    <path d="M16 3c-5 2-8 7-8 12 0 2.5.8 4.5 2 6" />
    <path d="M8.2 18.5C6.5 18.7 5 18 4 16.7M8 14.5c-1.7.1-3.1-.7-4-2M8.6 10.6c-1.6-.2-2.9-1.2-3.5-2.7M10.3 7C9 6.4 8.1 5.2 7.9 3.7" />
  </svg>
);

/** Filled verified seal, gold with an ink check. */
export const Verified = ({ size = 16, ...rest }: IconProps) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false" {...rest}>
    <path
      fill="currentColor"
      d="M12 1.8 14.4 4l3.2-.6.7 3.2 3 1.4-1.5 2.9 1.5 2.9-3 1.4-.7 3.2-3.2-.6L12 20l-2.4-2.2-3.2.6-.7-3.2-3-1.4L4.2 11 2.7 8.1l3-1.4.7-3.2 3.2.6L12 1.8Z"
    />
    {/* white on the blue seal, the ground on the gold one: one token, so
        the check is always the thing the seal is not */}
    <path d="m8.4 11.1 2.5 2.5 4.7-5" fill="none" stroke="var(--verified-ink)" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const XLogo = ({ size = 15, ...rest }: IconProps) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false" {...rest}>
    <path
      fill="currentColor"
      d="M17.8 3h3.1l-6.9 7.9L22 21h-6.4l-5-6.5L4.9 21H1.8l7.4-8.5L2 3h6.6l4.5 6L17.8 3Zm-1.1 16.1h1.7L7.6 4.8H5.8l10.9 14.3Z"
    />
  </svg>
);

/* iOS status cluster, for the desktop device mock. Filled, like the real
   ones, on the same 24 grid. */
export const CellularBars = (p: IconProps) => (
  <Icon {...p} stroke="none" fill="currentColor">
    <rect x="2" y="14" width="3.5" height="5" rx="1" />
    <rect x="7.5" y="11" width="3.5" height="8" rx="1" />
    <rect x="13" y="8" width="3.5" height="11" rx="1" />
    <rect x="18.5" y="5" width="3.5" height="14" rx="1" />
  </Icon>
);
export const Wifi = (p: IconProps) => (
  <Icon {...p} strokeWidth={2.2}>
    <path d="M2.5 9.5a14 14 0 0 1 19 0" />
    <path d="M6 13a9 9 0 0 1 12 0" />
    <path d="M9.5 16.5a4 4 0 0 1 5 0" />
    <circle cx="12" cy="19.5" r="0.9" fill="currentColor" stroke="none" />
  </Icon>
);
export const Battery = (p: IconProps) => (
  <Icon {...p} strokeWidth={1.6}>
    <rect x="2" y="7" width="18" height="10" rx="3" opacity="0.45" />
    <path d="M22 10.5v3" opacity="0.45" />
    <rect x="3.6" y="8.6" width="13.2" height="6.8" rx="1.8" fill="currentColor" stroke="none" />
  </Icon>
);
export const ChevronRight = (p: IconProps) => (
  <Icon {...p}><path d="m9.5 6 6 6-6 6" /></Icon>
);
export const Sliders = (p: IconProps) => (
  <Icon {...p}>
    <path d="M4 8h9M17 8h3M4 16h3M11 16h9" />
    <circle cx="15" cy="8" r="2" />
    <circle cx="9" cy="16" r="2" />
  </Icon>
);
