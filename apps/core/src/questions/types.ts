import { CHOICE_LETTERS } from '@miu/shared';
import { z } from 'zod';
import { isNumberAnswer, normalizeAnswer } from '../game/answers.js';

export const multipleChoiceQuestionSchema = z.object({
  id: z.string().min(1),
  topic: z.string().min(1),
  kind: z.literal('multipleChoice'),
  prompt: z.string().min(1),
  choices: z.tuple([z.string().min(1), z.string().min(1), z.string().min(1), z.string().min(1)]),
  answer: z.enum(CHOICE_LETTERS),
});

/**
 * An expected fill-in answer: never a number (it would clash with team
 * commands) and never empty once normalised (nothing could match it).
 */
const fillInAnswerSchema = z
  .string()
  .refine((text) => normalizeAnswer(text) !== '', 'must contain letters or digits')
  .refine((text) => !isNumberAnswer(text), 'a fill-in answer must not be a number');

export const fillInQuestionSchema = z.object({
  id: z.string().min(1),
  topic: z.string().min(1),
  kind: z.literal('fillIn'),
  prompt: z.string().min(1),
  /** Shown at reveal and matched after normalisation. */
  answer: fillInAnswerSchema,
  /** Other accepted spellings, matched the same way as the answer. */
  aliases: z.array(fillInAnswerSchema).default([]),
});

/** An approved question. */
export const questionSchema = z.discriminatedUnion('kind', [
  multipleChoiceQuestionSchema,
  fillInQuestionSchema,
]);

export type MultipleChoiceQuestion = z.infer<typeof multipleChoiceQuestionSchema>;
export type FillInQuestion = z.infer<typeof fillInQuestionSchema>;
export type Question = z.infer<typeof questionSchema>;
