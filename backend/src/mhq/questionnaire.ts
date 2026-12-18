import type { IsoDate } from '../common/dates';

/*
 * The Medical History Questionnaire (classic mhq.asp, mhq_eu.asp and the IKMS
 * mhq.asp). The questions are rows of the mhq2 table, their choices rows of
 * mhq2option, and a person's answers rows of mhq2r; a questionnaire expires
 * (view vmhq2r) and is then filled in again.
 */

export type Language = 'en' | 'es';

/** Classic mhq2.type 0 (text, or a text area when list=1), 1 and 2. */
export type QuestionKind = 'text' | 'long-text' | 'choice' | 'multiple';

export interface Question {
  id: number;
  text: string;
  kind: QuestionKind;
  options: { id: number; text: string }[];
  /** The question offers "N/A" (classic mhq2.notapp). */
  notApplicable: boolean;
  /** The question offers "None" (classic mhq2.none). */
  none: boolean;
}

/** One stored answer of the questionnaire on file. */
export interface AnswerOnFile {
  questionId: number;
  /** As stored: the text, an option id, or option ids separated by commas. */
  response: string;
  /** The answer in words (classic vmhq2r.responsetext). */
  text: string;
}

export interface QuestionnaireOnFile {
  answers: AnswerOnFile[];
  /** Documentation of treatment was uploaded with it. */
  attachment: boolean;
}

export interface QuestionnairePerson {
  /** Classic vdp.countrylanguage: ES shows the Spanish wording (TTS only). */
  language: Language;
  /** Classic gender 1: the question about pregnancy starts as "N/A". */
  male: boolean;
}

export abstract class QuestionnaireSource {
  /** False when no data source is configured. */
  abstract readonly available: boolean;
  abstract person(accountId: number): Promise<QuestionnairePerson | null>;
  /** The active questions, in the order they are asked. */
  abstract questions(language: Language): Promise<Question[]>;
  /** The questionnaire that has not expired, or null. */
  abstract onFile(accountId: number): Promise<QuestionnaireOnFile | null>;
}

export class NoQuestionnaireSource extends QuestionnaireSource {
  readonly available = false;
  person(): Promise<QuestionnairePerson | null> {
    return Promise.resolve(null);
  }
  questions(): Promise<Question[]> {
    return Promise.resolve([]);
  }
  onFile(): Promise<QuestionnaireOnFile | null> {
    return Promise.resolve(null);
  }
}

/** What classic stores for "N/A" and "None" (mhq.asp titlena, titlenone). */
export const SPECIAL_TEXT: Record<
  Language,
  { notApplicable: string; none: string }
> = {
  en: { notApplicable: 'N/A', none: 'None' },
  es: { notApplicable: 'N/A No Aplica', none: 'Ninguno' },
};

/** Classic mhq.asp: the question a male person starts with "N/A" on. */
export const NOT_APPLICABLE_FOR_MALE = 8;
/** Classic mhq.asp: the documentation upload sits under this question. */
export const ATTACHMENT_AFTER_QUESTION = 13;
/** Classic mhq.asp: 2 MB, JPG, PNG or PDF. */
export const ATTACHMENT_MAX_BYTES = 2 * 1024 * 1024;
/** Longest text answer accepted here. Classic has no limit of its own. */
export const ANSWER_MAX_LENGTH = 1000;

export type { IsoDate };
