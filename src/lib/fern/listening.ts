/** What Spotify says is playing. Nothing here is ever stored. */
export type Song = {
  title: string;
  /** The artists, or the show for a podcast. */
  by: string;
  cover: string | null;
  /** Its page on Spotify. */
  url: string;
};
export type Listening =
  /** Not set up for this copy of Fern, or not for this person. */
  | { state: "off" }
  | { state: "none" }
  /** Spotify ended the connection, as it does every 6 months. */
  | { state: "reconnect" }
  /** Spotify refuses this account until it is added to the app. */
  | { state: "denied" }
  | { state: "on"; song: Song | null }
  /** No answer now, and how long to leave Spotify alone. */
  | { state: "busy"; waitMs: number };

export const SPOTIFY = "https://open.spotify.com/";
/** How often to ask while Virtual Home is open and visible. */
export const ASK_EVERY = 15_000;
