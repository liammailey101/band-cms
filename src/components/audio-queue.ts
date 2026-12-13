/**
 * What a Site is playing (CONTEXT.md: Audio player): one queue of tracks and
 * one audio element for the whole page, so only one thing ever plays.
 * Release tracklists' play buttons (#184) and the Audio player Component
 * (#185) both work through it. Nothing plays until a visitor presses play
 * (WCAG 1.4.2). Browser-only: on the server it holds an empty queue.
 */

export type QueueTrack = {
  /** The audio's address on the Site (src/components/media.ts). */
  src: string;
  title: string;
  /** The Release it is from, as shown with it. */
  release: string;
  /** A clip, not the whole track. */
  clip: boolean;
};

export type QueueState = {
  tracks: readonly QueueTrack[];
  /** The track loaded, or -1 before anything is chosen. */
  index: number;
  playing: boolean;
  /** Seconds. */
  time: number;
  /** Seconds; 0 until known. */
  duration: number;
  /** 0 to 1. */
  volume: number;
};

export const EMPTY_QUEUE: QueueState = Object.freeze({ tracks: [], index: -1, playing: false, time: 0, duration: 0, volume: 1 });

/** The smallest part of the audio element the queue uses, so tests can stand one in. */
export type AudioLike = Pick<HTMLAudioElement, "src" | "currentTime" | "duration" | "paused" | "volume" | "play" | "pause" | "addEventListener"> & { preload: string };

export type AudioQueue = ReturnType<typeof createAudioQueue>;

export function createAudioQueue(makeAudio: () => AudioLike) {
  let state: QueueState = EMPTY_QUEUE;
  let audio: AudioLike | null = null;
  const listeners = new Set<() => void>();

  function set(change: Partial<QueueState>) {
    state = { ...state, ...change };
    for (const listener of listeners) listener();
  }

  function element() {
    if (audio) return audio;
    const made = makeAudio();
    made.preload = "metadata";
    made.addEventListener("play", () => set({ playing: true }));
    made.addEventListener("pause", () => set({ playing: false }));
    made.addEventListener("timeupdate", () => set({ time: made.currentTime }));
    made.addEventListener("durationchange", () => set({ duration: Number.isFinite(made.duration) ? made.duration : 0 }));
    made.addEventListener("volumechange", () => set({ volume: made.volume }));
    // On to the next track, stopping after the last.
    made.addEventListener("ended", () => {
      if (state.index < state.tracks.length - 1) load(state.index + 1, true);
      else set({ playing: false });
    });
    audio = made;
    return made;
  }

  function load(index: number, play: boolean) {
    const track = state.tracks[index];
    if (!track) return;
    const el = element();
    el.src = track.src;
    set({ index, time: 0, duration: 0 });
    if (play) void el.play().catch(() => set({ playing: false }));
  }

  const sameTracks = (a: readonly QueueTrack[], b: readonly QueueTrack[]) => a.length === b.length && a.every((t, i) => t.src === b[i]?.src && t.title === b[i]?.title);

  return {
    getState: () => state,
    /** Whether track `index` of `tracks` is the one loaded (the same file may be on two tracks: only the one pressed is). */
    isLoaded(tracks: readonly QueueTrack[], index: number) {
      return index === state.index && sameTracks(tracks, state.tracks);
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    /**
     * A visitor pressed play on a track of `tracks`: play it, with `tracks`
     * as the queue. Pressing the track already loaded pauses or resumes it.
     */
    playFrom(tracks: readonly QueueTrack[], index: number) {
      if (sameTracks(tracks, state.tracks) && index === state.index) return this.toggle();
      if (!sameTracks(tracks, state.tracks)) set({ tracks: [...tracks] });
      load(index, true);
    },
    /** Offer `tracks` without playing them, unless something is already loaded (which is kept). */
    offer(tracks: readonly QueueTrack[]) {
      if (state.index === -1 && !sameTracks(tracks, state.tracks)) set({ tracks: [...tracks] });
    },
    toggle() {
      if (state.index === -1) return load(0, true);
      const el = element();
      if (el.paused) void el.play().catch(() => set({ playing: false }));
      else el.pause();
    },
    next() {
      if (state.index < state.tracks.length - 1) load(state.index + 1, state.playing);
    },
    /** Back to the start of the track, or to the track before when within its first 3 seconds. */
    previous() {
      if (state.time > 3 || state.index <= 0) return this.seek(0);
      load(state.index - 1, state.playing);
    },
    seek(seconds: number) {
      if (state.index === -1) return;
      const el = element();
      el.currentTime = Math.max(0, Math.min(seconds, state.duration || seconds));
      set({ time: el.currentTime });
    },
    setVolume(volume: number) {
      element().volume = Math.max(0, Math.min(1, volume));
    },
  };
}

let shared: AudioQueue | null = null;

/** The page's one queue. */
export function siteAudioQueue(): AudioQueue {
  shared ??= createAudioQueue(() => new Audio());
  return shared;
}

/** "2:07" from seconds. */
export function clockTime(seconds: number) {
  const whole = Math.max(0, Math.floor(seconds || 0));
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor((whole % 3600) / 60);
  const secs = String(whole % 60).padStart(2, "0");
  return hours ? `${hours}:${String(minutes).padStart(2, "0")}:${secs}` : `${minutes}:${secs}`;
}
