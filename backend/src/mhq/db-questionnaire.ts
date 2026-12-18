import type { Database } from '../db/database';
import {
  QuestionnaireSource,
  type Language,
  type Question,
  type QuestionKind,
  type QuestionnaireOnFile,
  type QuestionnairePerson,
} from './questionnaire';

interface QuestionRow {
  idmhq2: number;
  name: string | null;
  name_ES: string | null;
  type: number;
  list: number | null;
  notapp: number | null;
  none: number | null;
}

interface OptionRow {
  idmhq2option: number;
  idmhq2: number;
  name: string | null;
  name_ES: string | null;
}

interface AnswerRow {
  idmhq2: number;
  response: string | null;
  responsetext: string | null;
  thepicture: string | null;
}

const text = (value: string | null | undefined) => (value ?? '').trim();

/** Classic mhq.asp: type 0 is a text box (a text area when list=1), 1 a list, 2 tick boxes. */
export function questionKind(type: number, list: number | null): QuestionKind {
  if (type === 1) return 'choice';
  if (type === 2) return 'multiple';
  return Number(list) === 1 ? 'long-text' : 'text';
}

/** The Spanish wording when there is one, else the English. */
const worded = (
  row: { name: string | null; name_ES: string | null },
  language: Language,
) =>
  language === 'es' && text(row.name_ES) ? text(row.name_ES) : text(row.name);

export function toQuestions(
  questions: QuestionRow[],
  options: OptionRow[],
  language: Language,
): Question[] {
  return questions.map((row) => ({
    id: row.idmhq2,
    text: worded(row, language),
    kind: questionKind(Number(row.type), row.list),
    options: options
      .filter((option) => option.idmhq2 === row.idmhq2)
      .map((option) => ({
        id: option.idmhq2option,
        text: worded(option, language),
      })),
    notApplicable: Number(row.notapp) === 1,
    none: Number(row.none) === 1,
  }));
}

/** ORDER_DATA_DRIVER=database: the questionnaire tables of DPMSS. */
export class DbQuestionnaire extends QuestionnaireSource {
  readonly available = true;

  constructor(private readonly db: Database) {
    super();
  }

  /** Classic mhq.asp 12-13 and the gender test on question 8. */
  async person(accountId: number): Promise<QuestionnairePerson | null> {
    const [row] = await this.db.query<{
      countrylanguage: string | null;
      gender: number | null;
    }>(`SELECT d.countrylanguage, d.gender FROM vdp d WHERE d.iddp = @id`, {
      id: accountId,
    });
    if (!row) return null;
    return {
      language: text(row.countrylanguage).toUpperCase() === 'ES' ? 'es' : 'en',
      male: Number(row.gender) === 1,
    };
  }

  /** Classic mhq.asp: "select * from mhq2 where active=1 order by orden". */
  async questions(language: Language): Promise<Question[]> {
    const [questions, options] = await Promise.all([
      this.db.query<QuestionRow>(
        `SELECT q.idmhq2, q.name, q.name_ES, q.type, q.list, q.notapp, q.[none]
           FROM mhq2 q WHERE q.active = 1 ORDER BY q.orden`,
      ),
      this.db.query<OptionRow>(
        `SELECT o.idmhq2option, o.idmhq2, o.name, o.name_ES
           FROM mhq2option o ORDER BY o.idmhq2option`,
      ),
    ]);
    return toQuestions(questions, options, language);
  }

  /** Classic mhq.asp: "from vmhq2r where ... iddp=... and expired=0". */
  async onFile(accountId: number): Promise<QuestionnaireOnFile | null> {
    const rows = await this.db.query<AnswerRow>(
      `SELECT m.idmhq2, m.response, m.responsetext, m.thepicture
         FROM vmhq2r m WHERE m.iddp = @id AND m.expired = 0`,
      { id: accountId },
    );
    if (rows.length === 0) return null;
    return {
      answers: rows.map((row) => ({
        questionId: row.idmhq2,
        response: text(row.response),
        text: text(row.responsetext) || text(row.response),
      })),
      attachment: rows.some((row) => text(row.thepicture) !== ''),
    };
  }
}
