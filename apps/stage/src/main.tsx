import type { StageEvent } from '@miu/shared';
import { connectCore, defaultCoreUrl } from '@miu/shared/ws-client';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { audioConfig } from './audio-config';
import { createAudioPlayer } from './audio-player';
import { onCues, presenter, startClock, useStage } from './store';
import './styles.css';

const { apply, setSocket } = useStage.getState();

/** Whether the browser is blocking the overlay's audio; reported to core, never shown to viewers. */
let audioBlocked = false;
const reportAudio = (blocked: boolean) => {
  audioBlocked = blocked;
  core.send({ type: blocked ? 'stage.audioBlocked' : 'stage.audioResumed' });
};

const audio = createAudioPlayer(audioConfig, {
  onBlocked: () => reportAudio(true),
  onResumed: () => reportAudio(false),
});
onCues((cues) => audio.play(cues));
useStage.subscribe(({ presenter: state, now }) => audio.update(presenter.present(state, now).audio));
startClock();

const onEvent = (event: StageEvent) => {
  apply(event);
  // Core dropped the warning (it restarted, or this socket reconnected) while audio is
  // still blocked: report it again.
  if (
    event.type === 'state.snapshot' &&
    audioBlocked &&
    !event.snapshot.warnings.some((w) => w.kind === 'audioBlocked')
  ) {
    reportAudio(true);
  }
};
const core = connectCore({ url: defaultCoreUrl(), role: 'stage', onEvent, onStatus: setSocket });

const root = document.getElementById('root');
if (!root) throw new Error('#root not found');
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
