import { ACCENTS, type AccentKey, type AvatarKey } from "@/lib/fern/onboarding";

export const AVATARS: Record<AvatarKey, { label: string; d: string }> = {
  leaf: { label: "Leaf", d: "M5 19C5 10 10 5 19 5c0 9-5 14-14 14zM5 19L13 11" },
  book: { label: "Book", d: "M4 5h6a2 2 0 012 2v12a2 2 0 00-2-2H4zM20 5h-6a2 2 0 00-2 2v12a2 2 0 012-2h6z" },
  sun: { label: "Sun", d: "M12 8a4 4 0 100 8 4 4 0 000-8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" },
  moon: { label: "Moon", d: "M21 12.8A9 9 0 1111.2 3a7 7 0 009.8 9.8z" },
  flame: { label: "Flame", d: "M12 3c1 4 5 5 5 10a5 5 0 01-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3-1-6 1-9z" },
  spark: { label: "Spark", d: "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z" },
};

export function AvatarGlyph({ avatar, size = 20 }: { avatar: AvatarKey; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={AVATARS[avatar].d} />
    </svg>
  );
}

/** The member card: name, picture and accent preview. Tilts gently toward the pointer. */
export function MemberCard({ name, accent, avatar, tilt }: { name: string; accent: AccentKey; avatar: AvatarKey; tilt: { x: number; y: number } }) {
  return (
    <div
      className="ob-member"
      style={{
        background: `linear-gradient(135deg,color-mix(in srgb,${ACCENTS[accent].light} 62%,#120d18) 0%,#16111c 70%)`,
        transform: `rotateX(${tilt.y}deg) rotateY(${tilt.x}deg)`,
      }}
    >
      <div className="ob-member-top">
        <b>Fern</b>
        <span>MEMBER CARD</span>
      </div>
      <div className="ob-member-body">
        <div className="ob-member-pic">
          <AvatarGlyph avatar={avatar} size={42} />
        </div>
        <div className="ob-member-info">
          <small>NAME</small>
          <div className="ob-member-name">{name.trim() || "friend"}</div>
          <div className="ob-member-meta">
            <div>
              MEMBER SINCE<b>{new Date().toLocaleDateString("en-US", { day: "2-digit", month: "short", year: "numeric" }).toUpperCase()}</b>
            </div>
          </div>
        </div>
      </div>
      <div className="ob-member-tag">A STUDIO FOR YOUR DAYS · A STUDIO FOR YOUR DAYS · A STUDIO FOR YOUR DAYS</div>
    </div>
  );
}
