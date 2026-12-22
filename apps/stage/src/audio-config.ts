import { parseAudioConfig } from '@miu/shared';
import raw from '../../../config/audio.json';

/** Music and SFX cues, validated when the stage loads. */
export const audioConfig = parseAudioConfig(raw, 'config/audio.json');
