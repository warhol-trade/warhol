import Image from "next/image";

/**
 * The mark itself, big. The solid banana pours full on load, then its fill
 * breathes through five coats, one by one: the BNB golden wash, the sol
 * wash, a glittery raw green, the mark's own ripe yellow, and the Warhol
 * neon, the same sweep the wordmark wears.
 * The cream line detailing rides on top; the echo ghosts behind.
 */
export function BananaArt({ className = "" }: { className?: string }) {
  return (
    <div className={`float-y relative ${className}`} aria-hidden="true">
      <div className="slide-stage">
      <div
        className="mark-layer -translate-x-[1.5%] translate-y-[1.5%]"
        style={{
          ["--mark" as string]: "url(/brand/banana-echo.svg)",
          background: "rgb(255 255 255 / 0.07)",
        }}
      />
      {/* the banana: masked wrapper carries the pour-in and the sheen,
          the three coats crossfade inside it */}
      <div
        className="mark-layer sheen"
        style={{
          ["--mark" as string]: "url(/brand/banana-solid.svg)",
          filter: "drop-shadow(0 24px 60px rgb(240 185 11 / 0.22))",
        }}
      >
        <span className="fill-cycle fill-bnb" />
        <span className="fill-cycle fill-sol" />
        <span className="fill-cycle fill-raw" />
        <span className="fill-cycle fill-gold" />
        <span className="fill-cycle fill-warhol" />
      </div>
      <Image
        src="/brand/banana-lines.svg"
        alt=""
        fill
        sizes="90vw"
        className="object-contain"
        priority
      />
      </div>
    </div>
  );
}
