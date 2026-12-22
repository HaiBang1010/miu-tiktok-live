import type { AudioConfig, SfxCue, SoundConfig } from '@miu/shared';
import type { AudioView } from './presenter';

/** Reports from the player; the stage never shows viewers anything about audio. */
export interface AudioPlayerHooks {
  /** The browser refused to play (autoplay policy); the stage stays silent. */
  onBlocked?: () => void;
  /** Sound is playing again after a block. */
  onResumed?: () => void;
}

export interface AudioPlayer {
  /** Starts or stops the music loop and applies the master volume. */
  update(view: AudioView): void;
  /** Plays each cue once, over whatever is already playing. */
  play(cues: readonly SfxCue[]): void;
}

/** Sounds are served by core at the same path as in the repo: `/assets/sfx/…`. */
const soundUrl = (sound: SoundConfig) => `/${sound.file}`;

/**
 * Plays the background music and SFX cues with DOM audio elements. It only
 * follows what the presenter decides. When the browser blocks playback it stays
 * silent and retries the music after the next click or key press on the page.
 */
export function createAudioPlayer(config: AudioConfig, hooks: AudioPlayerHooks = {}): AudioPlayer {
  let masterVolume = 1;
  let musicWanted = false;
  let blocked = false;
  let waitingForGesture = false;

  const music = new Audio(soundUrl(config.music));
  music.loop = true;
  music.preload = 'auto';
  // One preloaded element per cue; each play uses a copy so cues can overlap.
  const cueSounds = new Map(
    (Object.keys(config.cues) as SfxCue[]).map((cue) => {
      const element = new Audio(soundUrl(config.cues[cue]));
      element.preload = 'auto';
      return [cue, element] as const;
    }),
  );

  const setVolume = (element: HTMLAudioElement, sound: SoundConfig) => {
    element.volume = Math.min(1, Math.max(0, sound.volume * masterVolume));
  };

  function start(element: HTMLAudioElement): void {
    element.play().then(
      () => {
        if (!blocked) return;
        blocked = false;
        hooks.onResumed?.();
      },
      (error: unknown) => {
        if (error instanceof DOMException && error.name === 'NotAllowedError') {
          if (!blocked) {
            blocked = true;
            hooks.onBlocked?.();
          }
          waitForGesture();
        } else if (!(error instanceof DOMException && error.name === 'AbortError')) {
          // A missing or broken file: stay silent rather than break the overlay.
          console.warn(`audio: cannot play ${element.src}`, error);
        }
      },
    );
  }

  /** Browsers allow sound after a user gesture on the page; retry the music then. */
  function waitForGesture(): void {
    if (waitingForGesture) return;
    waitingForGesture = true;
    const retry = () => {
      waitingForGesture = false;
      removeEventListener('pointerdown', retry);
      removeEventListener('keydown', retry);
      if (musicWanted) start(music);
    };
    addEventListener('pointerdown', retry);
    addEventListener('keydown', retry);
  }

  return {
    update(view) {
      masterVolume = view.masterVolume;
      setVolume(music, config.music);
      if (view.music === musicWanted) return;
      musicWanted = view.music;
      if (musicWanted) start(music);
      else music.pause();
    },
    play(cues) {
      for (const cue of cues) {
        const template = cueSounds.get(cue);
        if (!template) continue;
        const element = template.cloneNode() as HTMLAudioElement;
        setVolume(element, config.cues[cue]);
        start(element);
      }
    },
  };
}
