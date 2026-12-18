import type { SampleState } from '../common/sample-state';
import {
  QuestionnaireSource,
  type Language,
  type Question,
  type QuestionnaireOnFile,
  type QuestionnairePerson,
} from './questionnaire';

export interface QuestionnaireSeed {
  /** Stand-in questions. The real ones are rows of the mhq2 table. */
  questions: (Question & { textEs?: string })[];
  people: { accountId: number; language: Language; male: boolean }[];
}

export const EMPTY_QUESTIONNAIRE_SEED: QuestionnaireSeed = {
  questions: [],
  people: [],
};

/**
 * Sample questionnaire for development (ORDER_DATA_DRIVER=memory). A
 * questionnaire filled in on the page is kept in SampleState, where the
 * sample dashboard and order form see it too.
 */
export class MemoryQuestionnaire extends QuestionnaireSource {
  readonly available = true;

  constructor(
    private readonly seed: QuestionnaireSeed,
    private readonly state: SampleState,
  ) {
    super();
  }

  person(accountId: number): Promise<QuestionnairePerson | null> {
    const found = this.seed.people.find(
      (person) => person.accountId === accountId,
    );
    // Demo build: someone who signed up since the start.
    const signedUp = this.state.signup(accountId);
    return Promise.resolve({
      language: found?.language ?? (signedUp?.language === 'es' ? 'es' : 'en'),
      male: found?.male ?? signedUp?.sex === 'Male',
    });
  }

  questions(language: Language): Promise<Question[]> {
    return Promise.resolve(
      this.seed.questions.map(({ textEs, ...question }) => ({
        ...question,
        text: language === 'es' && textEs ? textEs : question.text,
      })),
    );
  }

  onFile(accountId: number): Promise<QuestionnaireOnFile | null> {
    const { mhqAnswers, mhqAttachment } = this.state.get(accountId);
    if (!mhqAnswers) return Promise.resolve(null);
    return Promise.resolve({
      answers: mhqAnswers.map(({ questionId, values }) => {
        const question = this.seed.questions.find(
          (each) => each.id === questionId,
        );
        const words = values.map(
          (value) =>
            question?.options.find((option) => String(option.id) === value)
              ?.text ?? value,
        );
        return {
          questionId,
          response: values.join(','),
          text: words.join(', '),
        };
      }),
      attachment: mhqAttachment === true,
    });
  }
}
