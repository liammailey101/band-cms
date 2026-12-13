import { describe, expect, it } from "vitest";
import { clockTime, createAudioQueue, type AudioLike, type QueueTrack } from "./audio-queue";

/** An audio element stand-in: plays when asked, fires events like a browser's. */
function fakeAudio() {
  const handlers = new Map<string, (() => void)[]>();
  const fire = (type: string) => handlers.get(type)?.forEach((handler) => handler());
  const audio = {
    src: "",
    currentTime: 0,
    duration: Number.NaN,
    paused: true,
    volume: 1,
    preload: "",
    played: [] as string[],
    play: async () => {
      audio.paused = false;
      audio.played.push(audio.src);
      fire("play");
    },
    pause: () => {
      audio.paused = true;
      fire("pause");
    },
    addEventListener: (type: string, handler: () => void) => handlers.set(type, [...(handlers.get(type) ?? []), handler]),
    fire,
  };
  return audio;
}

const tracks: QueueTrack[] = ["a", "b", "c"].map((name) => ({ src: `/_media/${name}/original`, title: name.toUpperCase(), release: "Album", clip: false }));

function given() {
  const audio = fakeAudio();
  let made = 0;
  const queue = createAudioQueue(() => {
    made++;
    return audio as unknown as AudioLike;
  });
  return { audio, queue, made: () => made };
}

describe("the Site's audio queue", () => {
  it("plays nothing, and makes no audio element, until a visitor presses play", () => {
    const { queue, made } = given();
    queue.offer(tracks);
    expect(queue.getState()).toMatchObject({ index: -1, playing: false, tracks });
    expect(made()).toBe(0);
  });

  it("plays the track pressed, then the ones after it, stopping after the last", async () => {
    const { audio, queue } = given();
    queue.playFrom(tracks, 1);
    await Promise.resolve();
    expect(queue.getState()).toMatchObject({ index: 1, playing: true });
    expect(audio.preload).toBe("metadata");
    audio.fire("ended");
    expect(queue.getState().index).toBe(2);
    audio.paused = true;
    audio.fire("ended");
    expect(queue.getState()).toMatchObject({ index: 2, playing: false });
    expect(audio.played).toEqual([tracks[1]!.src, tracks[2]!.src]);
  });

  it("pauses and resumes when the loaded track is pressed again, and starts over from another list", () => {
    const { audio, queue } = given();
    queue.playFrom(tracks, 0);
    queue.playFrom(tracks, 0);
    expect(queue.getState().playing).toBe(false);
    queue.playFrom(tracks, 0);
    expect(queue.getState().playing).toBe(true);
    const other = [{ ...tracks[2]!, title: "Elsewhere" }];
    queue.playFrom(other, 0);
    expect(queue.getState()).toMatchObject({ tracks: other, index: 0 });
    expect(audio.src).toBe(tracks[2]!.src);
  });

  it("knows which track is loaded when one file is on two tracks", () => {
    const { queue } = given();
    const twice = [tracks[0]!, { ...tracks[0]!, title: "A (again)" }];
    queue.playFrom(twice, 1);
    expect([queue.isLoaded(twice, 0), queue.isLoaded(twice, 1), queue.isLoaded(tracks, 1)]).toEqual([false, true, false]);
  });

  it("keeps what is loaded when another list is offered", () => {
    const { queue } = given();
    queue.playFrom(tracks, 2);
    queue.offer([tracks[0]!]);
    expect(queue.getState()).toMatchObject({ tracks, index: 2 });
  });

  it("goes to the next and previous tracks, back to the start when well into one, and seeks within it", () => {
    const { audio, queue } = given();
    queue.playFrom(tracks, 0);
    queue.next();
    expect(queue.getState().index).toBe(1);
    audio.duration = 120;
    audio.fire("durationchange");
    queue.seek(30);
    expect(queue.getState().time).toBe(30);
    queue.previous();
    expect(queue.getState()).toMatchObject({ index: 1, time: 0 });
    queue.previous();
    expect(queue.getState().index).toBe(0);
    audio.fire("durationchange");
    queue.seek(500);
    expect(audio.currentTime).toBe(120);
  });

  it("tells subscribers about every change", () => {
    const { queue } = given();
    let calls = 0;
    const stop = queue.subscribe(() => calls++);
    queue.playFrom(tracks, 0);
    stop();
    queue.next();
    expect(calls).toBeGreaterThan(0);
    const before = calls;
    queue.next();
    expect(calls).toBe(before);
  });
});

describe("clock times", () => {
  it("reads as minutes and seconds, with hours when long", () => {
    expect([0, 7, 127, 3725, Number.NaN].map(clockTime)).toEqual(["0:00", "0:07", "2:07", "1:02:05", "0:00"]);
  });
});
