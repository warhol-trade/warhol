"use client";

import { useEffect, useRef } from "react";
import { liquidGlass } from "@/lib/liquid-glass";

type Props = React.HTMLAttributes<HTMLDivElement> & { strength?: number; as?: "div" | "a"; href?: string; target?: string; rel?: string };

/** A liquid-glass card: refracts whatever sits behind it (Chromium), frosted elsewhere. */
export function Glass({ strength = -70, className = "", children, as = "div", ...rest }: Props) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    const g = liquidGlass(ref.current, { scale: strength, chroma: 4, border: 0.09, mapBlur: 8, blur: 1.5, saturate: 1.5, fallbackBlur: 14 });
    return () => g.destroy();
  }, [strength]);
  const Tag = as as "div";
  return (
    <Tag ref={ref as React.Ref<HTMLDivElement>} className={`glass ${className}`} {...rest}>
      {children}
    </Tag>
  );
}
