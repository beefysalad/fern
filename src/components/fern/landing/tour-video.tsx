"use client";

import { useRef, useState } from "react";

/**
 * Click-to-play product tour. Nothing downloads until the visitor presses play
 * (the <video> only mounts then, so `preload="auto"` is safe), and it never autoplays because the video has narration.
 */
export function TourVideo() {
  const [started, setStarted] = useState(false);
  const video = useRef<HTMLVideoElement>(null);

  const start = () => {
    setStarted(true);
    // The <video> mounts on the next render, so play once it exists (inside the click gesture's task).
    requestAnimationFrame(() => void video.current?.play().catch(() => {}));
  };

  return (
    <div className="tour-frame">
      {started ? (
        <video
          ref={video}
          className="tour-video"
          controls
          playsInline
          preload="auto"
          poster="/video/fern-tour-poster.jpg"
          aria-label="Fern intro from Patrick, about 2 minutes"
        >
          <source src="/video/fern-tour.mp4" type="video/mp4" />
        </video>
      ) : (
        <button type="button" className="tour-poster" onClick={start} aria-label="Play the 2-minute Fern intro">
          {/* eslint-disable-next-line @next/next/no-img-element -- static poster, fixed aspect ratio */}
          <img src="/video/fern-tour-poster.jpg" alt="" width={1280} height={720} loading="lazy" decoding="async" />
          <span className="tour-play" aria-hidden="true">
            <svg width="26" height="26" viewBox="0 0 24 24" fill="currentColor">
              <path d="M8 5.5v13a1 1 0 001.5.86l11-6.5a1 1 0 000-1.72l-11-6.5A1 1 0 008 5.5z" />
            </svg>
          </span>
          <span className="tour-label">Watch the 2-minute intro</span>
        </button>
      )}
    </div>
  );
}
