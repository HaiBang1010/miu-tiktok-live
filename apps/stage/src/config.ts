import { parseStageConfig } from '@miu/shared';
import raw from '../../../config/stage.json';

/** Overlay rules, validated when the stage loads. */
export const stageConfig = parseStageConfig(raw, 'config/stage.json');
