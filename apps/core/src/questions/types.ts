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

/** An approved question. Fill-in questions join this union later. */
export const questionSchema = z.discriminatedUnion('kind', [multipleChoiceQuestionSchema]);

export type MultipleChoiceQuestion = z.infer<typeof multipleChoiceQuestionSchema>;
export type Question = z.infer<typeof questionSchema>;
