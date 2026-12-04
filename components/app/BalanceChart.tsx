"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Balance over time on TradingView's Lightweight Charts: a soft yellow area, no grid, a crosshair
 * that shows the exact value and time. Colours follow the dashboard's light or dark theme.
 */
type Point = { at: string; usd: number };

function palette() {
  const dark = document.documentElement.classList.contains("dark");
  return dark
    ? { line: "#ffd23f", top: "rgba(255,210,63,0.30)", bottom: "rgba(255,210,63,0)", text: "#9c9c9a", cross: "#5a5a5c" }
    : { line: "#e6a800", top: "rgba(255,200,0,0.32)", bottom: "rgba(255,200,0,0)", text: "#8a8a8a", cross: "#c9c9c5" };
}

export function BalanceChart({ points, height = 170 }: { points: Point[]; height?: number }) {
  const box = useRef<HTMLDivElement>(null);
  const [tip, setTip] = useState<{ x: number; v: number; t: number } | null>(null);

  useEffect(() => {
    const el = box.current;
    if (!el || points.length < 2) return;
    let dead = false;
    let cleanup = () => {};
    import("lightweight-charts").then(({ createChart, AreaSeries, CrosshairMode, LineStyle }) => {
      if (dead) return;
      const c = palette();
      const chart = createChart(el, {
        height,
        autoSize: true,
        layout: { background: { color: "transparent" }, textColor: c.text, fontFamily: "Inter, system-ui, sans-serif", fontSize: 11, attributionLogo: false },
        grid: { vertLines: { visible: false }, horzLines: { visible: false } },
        rightPriceScale: { visible: false },
        leftPriceScale: { visible: false },
        timeScale: { visible: false, borderVisible: false, fixLeftEdge: true, fixRightEdge: true },
        crosshair: {
          mode: CrosshairMode.Magnet,
          vertLine: { color: c.cross, width: 1, style: LineStyle.Dashed, labelVisible: false },
          horzLine: { visible: false, labelVisible: false },
        },
        handleScroll: false,
        handleScale: false,
      });
      const series = chart.addSeries(AreaSeries, {
        lineColor: c.line, lineWidth: 2, topColor: c.top, bottomColor: c.bottom,
        priceLineVisible: false, lastValueVisible: false, crosshairMarkerRadius: 4,
        crosshairMarkerBorderColor: "#ffffff", crosshairMarkerBackgroundColor: c.line,
      });
      // one point per second at most, oldest first
      const seen = new Map<number, number>();
      for (const p of points) seen.set(Math.floor(new Date(p.at).getTime() / 1000), p.usd);
      const data = [...seen.entries()].sort((a, b) => a[0] - b[0]).map(([time, value]) => ({ time: time as never, value }));
      series.setData(data);
      chart.timeScale().fitContent();
      chart.subscribeCrosshairMove((param) => {
        const d = param.time != null ? (param.seriesData.get(series) as { value?: number } | undefined) : undefined;
        if (!param.point || d?.value == null) return setTip(null);
        setTip({ x: param.point.x, v: d.value, t: Number(param.time) * 1000 });
      });
      const retheme = new MutationObserver(() => {
        const n = palette();
        chart.applyOptions({ layout: { textColor: n.text }, crosshair: { vertLine: { color: n.cross } } });
        series.applyOptions({ lineColor: n.line, topColor: n.top, bottomColor: n.bottom, crosshairMarkerBackgroundColor: n.line });
      });
      retheme.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
      cleanup = () => { retheme.disconnect(); chart.remove(); };
    });
    return () => { dead = true; cleanup(); };
  }, [points, height]);

  if (points.length < 2) {
    return <div className="ap-chart-empty" style={{ height }}>Your chart fills in as Warhol records your balance each hour.</div>;
  }
  return (
    <div className="bc" style={{ height }}>
      <div ref={box} className="bc-box" />
      {tip && (
        <div className="bc-tip" style={{ left: Math.max(48, Math.min(tip.x, (box.current?.clientWidth ?? 300) - 48)) }}>
          <b>${tip.v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</b>
          <span>{new Date(tip.t).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</span>
        </div>
      )}
    </div>
  );
}
