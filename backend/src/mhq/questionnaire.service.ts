import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  PayloadTooLargeException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { SessionUser } from '../auth/session.types';
import { AccountBridge, BridgeError } from '../classic/account-bridge';
import { sniff, type CheckedFile } from '../classic/images';
import type { IsoDate } from '../common/dates';
import { DashboardSource, type MhqStatus } from '../dashboard/dashboard';
import { OrderProfiles } from '../orders/sources';
import type { Site } from '../site/sites';
import {
  ANSWER_MAX_LENGTH,
  ATTACHMENT_AFTER_QUESTION,
  ATTACHMENT_MAX_BYTES,
  NOT_APPLICABLE_FOR_MALE,
  QuestionnaireSource,
  SPECIAL_TEXT,
  type Language,
  type Question,
} from './questionnaire';

export interface QuestionView extends Question {
  /** The answer on file, when the questionnaire has not expired. */
  answer: { text: string; optionIds: number[] } | null;
  /** How an empty form starts on this question. */
  preset: 'not-applicable' | null;
}

export interface QuestionnaireView {
  status: MhqStatus;
  /** When a valid one expires, or when an expired one ran out. */
  date: IsoDate | null;
  language: Language;
  /** False while one is on file, and when it cannot be saved right now. */
  canSave: boolean;
  questions: QuestionView[];
  attachment: {
    /** The upload sits under this question, as on the classic page. */
    afterQuestionId: number;
    onFile: boolean;
    maxBytes: number;
  };
}

/** One answer as the page sends it. */
export interface AnswerInput {
  questionId: number;
  text?: string;
  optionIds?: number[];
  special?: 'not-applicable' | 'none';
}

const isTextKind = (question: Question) =>
  question.kind === 'text' || question.kind === 'long-text';

/** What the page sent, checked for shape before anything looks at it. */
export function parseAnswers(raw: unknown): AnswerInput[] {
  let list: unknown = raw;
  if (typeof raw === 'string') {
    try {
      list = JSON.parse(raw);
    } catch {
      list = null;
    }
  }
  if (!Array.isArray(list) || list.length > 200) {
    throw new BadRequestException({
      code: 'MHQ_INVALID',
      message: 'The questionnaire could not be read. Please try again.',
    });
  }
  return list.map((entry: unknown): AnswerInput => {
    const item = (entry ?? {}) as Record<string, unknown>;
    const ids = Array.isArray(item.optionIds) ? item.optionIds : [];
    if (
      !Number.isSafeInteger(item.questionId) ||
      (item.text !== undefined && typeof item.text !== 'string') ||
      ids.length > 100 ||
      !ids.every((id) => Number.isSafeInteger(id)) ||
      (item.special !== undefined &&
        item.special !== 'not-applicable' &&
        item.special !== 'none')
    ) {
      throw new BadRequestException({
        code: 'MHQ_INVALID',
        message: 'The questionnaire could not be read. Please try again.',
      });
    }
    return {
      questionId: item.questionId as number,
      text: item.text,
      optionIds: ids as number[],
      special: item.special,
    };
  });
}

/**
 * One question's answer as classic stores it, or null when it is missing or
 * not one of the question's own choices.
 */
export function toStored(
  question: Question,
  answer: AnswerInput | undefined,
  language: Language,
): string[] | null {
  if (!answer) return null;
  if (answer.special) {
    // The classic boxes write "N/A" or "None" into a text answer only.
    if (!isTextKind(question)) return null;
    if (answer.special === 'not-applicable') {
      return question.notApplicable
        ? [SPECIAL_TEXT[language].notApplicable]
        : null;
    }
    return question.none ? [SPECIAL_TEXT[language].none] : null;
  }
  if (isTextKind(question)) {
    const text = (answer.text ?? '').trim();
    return text && text.length <= ANSWER_MAX_LENGTH ? [text] : null;
  }
  const chosen = [...new Set(answer.optionIds ?? [])];
  const own = chosen.every((id) =>
    question.options.some((option) => option.id === id),
  );
  if (!own || chosen.length === 0) return null;
  if (question.kind === 'choice' && chosen.length !== 1) return null;
  return chosen.map(String);
}

@Injectable()
export class QuestionnaireService {
  private readonly logger = new Logger('Questionnaire');
  /** Saves in progress, so a double click sends one questionnaire. */
  private readonly saving = new Set<number>();

  constructor(
    private readonly source: QuestionnaireSource,
    private readonly dashboard: DashboardSource,
    private readonly bridge: AccountBridge,
    private readonly profiles: OrderProfiles,
  ) {}

  /** Classic mhq.asp: the form, or the answers on file with the form locked. */
  async view(site: Site, user: SessionUser): Promise<QuestionnaireView> {
    const { status, date, language, male } = await this.person(site, user);
    const [questions, onFile] = await Promise.all([
      this.source.questions(language),
      status === 'valid' ? this.source.onFile(user.accountId) : null,
    ]);
    return {
      status,
      date,
      language,
      canSave: status !== 'valid' && this.bridge.availableOn(site.id),
      questions: questions.map((question) => {
        const stored = onFile?.answers.find(
          (answer) => answer.questionId === question.id,
        );
        return {
          ...question,
          answer: stored
            ? {
                text: stored.text,
                optionIds: isTextKind(question)
                  ? []
                  : stored.response
                      .split(',')
                      .map((id) => Number(id.trim()))
                      .filter((id) => Number.isSafeInteger(id) && id > 0),
              }
            : null,
          preset:
            male &&
            question.id === NOT_APPLICABLE_FOR_MALE &&
            question.notApplicable &&
            isTextKind(question)
              ? 'not-applicable'
              : null,
        };
      }),
      attachment: {
        afterQuestionId: ATTACHMENT_AFTER_QUESTION,
        onFile: onFile?.attachment ?? false,
        maxBytes: ATTACHMENT_MAX_BYTES,
      },
    };
  }

  /**
   * Classic mhqupload.asp, which still does the saving: the answers, the
   * optional documentation, the alerts to staff and the signed PDF.
   */
  async save(
    site: Site,
    user: SessionUser,
    input: { accepted: boolean; answers: AnswerInput[] },
    upload: { buffer: Buffer; size: number } | undefined,
  ): Promise<{ status: MhqStatus }> {
    const { status, language } = await this.person(site, user);
    if (status === 'valid') {
      throw new ConflictException({
        code: 'MHQ_ALREADY_COMPLETED',
        message: 'Your Medical History Questionnaire is already on file.',
      });
    }
    if (!input.accepted) {
      throw new BadRequestException({
        code: 'MHQ_NOTICE_NOT_ACCEPTED',
        message:
          'Please confirm that you have read the HIPAA Notice of Information Practices and Privacy Statement.',
      });
    }
    if (!this.bridge.availableOn(site.id)) {
      throw new ServiceUnavailableException({
        code: 'MHQ_UNAVAILABLE',
        message:
          'The questionnaire cannot be saved right now. Please try again later.',
      });
    }

    const questions = await this.source.questions(language);
    const known = new Set(questions.map((question) => question.id));
    if (input.answers.some((answer) => !known.has(answer.questionId))) {
      throw new BadRequestException({
        code: 'MHQ_INVALID',
        message: 'The questionnaire has changed. Please reload the page.',
      });
    }
    const missing: number[] = [];
    const fields = questions.map((question) => {
      const values = toStored(
        question,
        input.answers.find((answer) => answer.questionId === question.id),
        language,
      );
      if (!values) missing.push(question.id);
      return { questionId: question.id, values: values ?? [] };
    });
    if (missing.length > 0 || fields.length === 0) {
      throw new BadRequestException({
        code: 'MHQ_INCOMPLETE',
        message: 'Please answer every question.',
        questions: missing,
      });
    }

    const attachment = this.attachment(upload);
    if (this.saving.has(user.accountId)) {
      throw new ConflictException({
        code: 'MHQ_SAVING',
        message: 'Your questionnaire is being saved. Please wait a moment.',
      });
    }
    this.saving.add(user.accountId);
    try {
      await this.bridge.saveQuestionnaire(
        site.id,
        user.accountId,
        fields,
        attachment,
      );
    } catch (error) {
      if (!(error instanceof BridgeError)) {
        this.logger.error(`Questionnaire not saved: ${String(error)}`);
      }
      // The classic page stores the answers first and makes the signed PDF
      // after. When it fails in between, the questionnaire is on file all
      // the same: say so, instead of asking for it again and then refusing.
      this.profiles.forget(user.accountId);
      const after = await this.dashboard
        .person(site.id, user.accountId)
        .catch(() => null);
      if (after?.mhq.status === 'valid') {
        this.logger.warn(
          'Questionnaire stored, but the classic page failed afterwards (its PDF may be missing)',
        );
        return { status: 'valid' };
      }
      throw new BadGatewayException({
        code: 'MHQ_NOT_SAVED',
        message:
          'Your questionnaire could not be saved. Please try again in a few minutes.',
      });
    } finally {
      this.saving.delete(user.accountId);
    }
    // Ordering was waiting for this: do not make it wait for its cache too.
    this.profiles.forget(user.accountId);
    return { status: 'valid' };
  }

  /** Classic mhq.asp: optional, JPG, PNG or PDF, 2 MB at most. */
  private attachment(
    upload: { buffer: Buffer; size: number } | undefined,
  ): CheckedFile | null {
    if (!upload || upload.size === 0) return null;
    if (upload.size > ATTACHMENT_MAX_BYTES) {
      throw new PayloadTooLargeException({
        code: 'MHQ_ATTACHMENT_TOO_LARGE',
        message: 'The documentation file can be 2 MB at most.',
      });
    }
    const kind = sniff(upload.buffer);
    if (kind !== 'jpg' && kind !== 'png' && kind !== 'pdf') {
      throw new BadRequestException({
        code: 'MHQ_ATTACHMENT_TYPE',
        message: 'The documentation has to be a JPG, PNG or PDF file.',
      });
    }
    return { kind, bytes: upload.buffer };
  }

  private async person(site: Site, user: SessionUser) {
    if (user.kind !== 'talent') {
      throw new ForbiddenException({
        code: 'NOT_FOR_ACCOUNT_TYPE',
        message: 'The questionnaire is not available for this type of account.',
      });
    }
    if (!this.source.available || !this.dashboard.available) {
      throw new ServiceUnavailableException({
        code: 'MHQ_UNAVAILABLE',
        message: 'The questionnaire is not available right now.',
      });
    }
    const [person, details] = await Promise.all([
      this.dashboard.person(site.id, user.accountId),
      this.source.person(user.accountId),
    ]);
    if (!person || !details) {
      throw new NotFoundException({
        code: 'ACCOUNT_NOT_FOUND',
        message: 'Account not found',
      });
    }
    return {
      ...person.mhq,
      male: details.male,
      // Only classic TTS has the Spanish wording (its mhq.asp); IKMS asks in English.
      language: site.id === 'tts' ? details.language : ('en' as const),
    };
  }
}
