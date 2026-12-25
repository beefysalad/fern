"use client";

import { useState } from "react";
import { authClient } from "@/lib/auth-client";
import { useFernDesktop } from "@/lib/fern/desktop";
import { SPOTIFY, type Song } from "@/lib/fern/listening";
import type { Doing } from "@/lib/fern/virtual-home-store";
import { BrandMark } from "../../brand-mark";
import type { Music } from "../../hooks/listening";
import { Icon } from "../../icon";
import { Card, type CardProps } from "./cards";

function Playing({ song }: { song: Song }) {
  return (
    <div className="vh-playing">
      <p>Listening to</p>
      <a className="vh-song" href={song.url} target="_blank" rel="noopener noreferrer" aria-label={`${song.title}${song.by && ` by ${song.by}`}. Open in Spotify`}>
        {/* eslint-disable-next-line @next/next/no-img-element -- Spotify asks for its own picture, unchanged */}
        {song.cover ? <img src={song.cover} alt="" width={56} height={56} referrerPolicy="no-referrer" /> : <i aria-hidden="true"><Icon n="play" /></i>}
        <span><b>{song.title}</b>{song.by}</span>
        <BrandMark name="Spotify" size={26} />
      </a>
    </div>
  );
}

function Connect({ music, again = false }: { music: Music; again?: boolean }) {
  const desktop = useFernDesktop();
  const [busy, setBusy] = useState(false);
  const word = again ? "Connect again" : "Connect Spotify";
  // The app window cannot leave Fern, so this is done in the browser. The window looks again when it is back in front.
  if (desktop.present) return <a className="btn btn-a btn-sm" href="/virtual-home" target="_blank" rel="noopener noreferrer">{word} in your browser</a>;
  return <button type="button" className="btn btn-a btn-sm" disabled={busy} aria-busy={busy} onClick={() => { setBusy(true); void music.connect().finally(() => setBusy(false)); }}>{word}</button>;
}

function Disconnect({ music }: { music: Music }) {
  const [busy, setBusy] = useState(false);
  return <button type="button" className="btn btn-s btn-sm" disabled={busy} aria-busy={busy} onClick={() => { setBusy(true); void music.disconnect().finally(() => setBusy(false)); }}>Disconnect</button>;
}

/** What Fern knows about your music, in one place for both cards. */
function Now({ music: { now, song } }: { music: Music }) {
  if (song) return <Playing song={song} />;
  switch (now?.state) {
    case "on": return <p>Nothing playing on Spotify right now.</p>;
    case "reconnect": return <p>Fern lost its connection to Spotify. Spotify ends it every 6 months, so connect again.</p>;
    case "denied": return <p>Spotify does not let Fern read this account yet. Ask whoever runs this Fern to add you to its Spotify app.</p>;
    case "busy": return <p>Spotify is not answering right now. Fern tries again by itself.</p>;
    default: return null;
  }
}

/** You: opens beside your character. */
export function YouCard({ music, room, onLook, ...card }: CardProps & { music: Music; room: string; onLook: (() => void) | null }) {
  const name = authClient.useSession().data?.user.name.trim() || "You", state = music.now?.state;
  return (
    <Card title={name} {...card}>
      {state === "off" ? <p>In the {room}</p> : <Now music={music} />}
      {state === "none" && <p>Connect Spotify to see here what you are listening to.</p>}
      <div className="vh-acts">
        {state === "none" && <Connect music={music} />}
        {state === "reconnect" && <Connect music={music} again />}
        <button type="button" className="btn btn-s btn-sm" disabled={!onLook} onClick={() => onLook?.()}>Change how you look</button>
      </div>
    </Card>
  );
}

/** The music deck: a way out to Spotify, and where you connect it. Fern only sees what plays and cannot change it. */
export function DeckCard({ music, doing, onPick, onDone, ...card }: CardProps & { music: Music; doing: Doing | null; onPick: () => void; onDone: () => void }) {
  const listening = doing?.use === "deck", state = music.now?.state, linked = state === "on" || state === "busy" || state === "denied" || state === "reconnect";
  return (
    <Card title="Music deck" {...card}>
      <Now music={music} />
      {state === "none" && <p>Connect Spotify and Fern shows what you are listening to. Only you see it, and Fern cannot play or change anything.</p>}
      {!linked && <p>{listening ? "Your character is listening. Only Virtual Home shows this." : "Open Spotify opens it in a new tab, and your character puts a record on. Nothing is saved."}</p>}
      <div className="vh-acts">
        {state === "none" && <Connect music={music} />}
        {state === "reconnect" && <Connect music={music} again />}
        <a className={`btn btn-sm ${state === "none" || state === "reconnect" ? "btn-s" : "btn-a"}`} href={SPOTIFY} target="_blank" rel="noopener noreferrer" onClick={onPick}>Open Spotify<Icon n="out" /></a>
        {listening && <button type="button" className="btn btn-s btn-sm" onClick={onDone}>I&apos;m done</button>}
        {linked && <Disconnect music={music} />}
      </div>
    </Card>
  );
}
