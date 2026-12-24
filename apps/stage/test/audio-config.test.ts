import { describe, expect, it } from 'vitest';
import { parseAudioConfig } from '@miu/shared';
import shipped from '../../../config/audio.json';

describe('audio config', () => {
  it('loads the shipped config/audio.json: quiet looping music, full-volume SFX for every cue', () => {
    const audio = parseAudioConfig(shipped);
    expect(audio.music.volume).toBe(0.4);
    expect(Object.keys(audio.cues).sort()).toEqual(
      ['countdownTick', 'levelUp', 'questionOpen', 'reveal', 'roomEvent', 'roundWinner'].sort(),
    );
    for (const cue of Object.values(audio.cues)) expect(cue.volume).toBe(1);
    expect(audio.countdownTickSeconds).toBe(5);
    // The host's switch and slider start here after every core start.
    expect(audio.defaults).toEqual({ musicOn: true, masterVolume: 1 });
  });

  const valid = parseAudioConfig(shipped);
  const withCue = (cue: Record<string, unknown>) => ({
    ...valid,
    cues: { ...valid.cues, reveal: { ...valid.cues.reveal, ...cue } },
  });
  const { reveal: _reveal, ...cuesWithoutReveal } = valid.cues;
  const { roomEvent: _roomEvent, ...cuesWithoutRoomEvent } = valid.cues;

  it.each([
    ['a missing music section', { ...valid, music: undefined }],
    ['a missing cue', { ...valid, cues: cuesWithoutReveal }],
    ['no room-event cue', { ...valid, cues: cuesWithoutRoomEvent }],
    ['an unknown cue', { ...valid, cues: { ...valid.cues, applause: valid.cues.reveal } }],
    ['a volume above 1', withCue({ volume: 1.5 })],
    ['a negative volume', withCue({ volume: -0.1 })],
    ['a file outside the sounds folder', withCue({ file: 'assets/cats/reveal.wav' })],
    ['a file that is not audio', withCue({ file: 'assets/sfx/reveal.txt' })],
    ['no countdown ticks', { ...valid, countdownTickSeconds: 0 }],
    ['no audio defaults', { ...valid, defaults: undefined }],
    ['a master volume above 1', { ...valid, defaults: { ...valid.defaults, masterVolume: 1.2 } }],
    ['a music switch that is not a boolean', { ...valid, defaults: { ...valid.defaults, musicOn: 'yes' } }],
  ])('rejects %s', (_name, input) => {
    expect(() => parseAudioConfig(input)).toThrow(/Invalid config audio\.json/);
  });
});
