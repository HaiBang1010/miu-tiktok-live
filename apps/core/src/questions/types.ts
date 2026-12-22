import { CHOICE_LETTERS } from '@miu/shared';
import { z } from 'zod';

export const multipleChoiceQuestionSchema = z.object({
  id: z.string().min(1),
  topic: z.string().min(1),
  kind: z.literal('multipleChoice'),
  prompt: z.string().min(1),
  choices: z.tuple([z.string().min(1), z.string().min(1), z.string().min(1), z.string().min(1)]),
  answer: z.enum(CHOICE_LETTERS),
});

/** A question players answer by typing; judged against `answer` and its `aliases`. */
export const fillInQuestionSchema = z.object({
  id: z.string().min(1),
  topic: z.string().min(1),
  kind: z.literal('fillIn'),
  prompt: z.string().min(1),
  answer: z.string().min(1),
  aliases: z.array(z.string().min(1)).default([]),
});

/** An approved question. */
export const questionSchema = z.discriminatedUnion('kind', [
  multipleChoiceQuestionSchema,
  fillInQuestionSchema,
]);

export type MultipleChoiceQuestion = z.infer<typeof multipleChoiceQuestionSchema>;
export type FillInQuestion = z.infer<typeof fillInQuestionSchema>;
export type Question = z.infer<typeof questionSchema>;
