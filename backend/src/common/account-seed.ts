import type { ConfigService } from '@nestjs/config';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import type { SamplePicture } from '../classic/sample-account-bridge';
import type { IdentitySeed } from '../identity/identity';
import type { QuestionnaireSeed } from '../mhq/memory-questionnaire';

/**
 * Sample data for the questionnaire, the ID upload, the profile picture and
 * the Clear ID (ORDER_DATA_DRIVER=memory), read from DEV_ACCOUNT_DATA_FILE.
 */
export interface AccountSeed extends IdentitySeed {
  questionnaire: QuestionnaireSeed;
  /** The sample people who have an approved profile picture, and its size. */
  pictures: SamplePicture[];
}

export function loadAccountSeed(config: ConfigService): AccountSeed {
  const file =
    config.get<string>('DEV_ACCOUNT_DATA_FILE')?.trim() ||
    'dev-account-data.json';
  const path = resolve(process.cwd(), file);
  const parsed = JSON.parse(readFileSync(path, 'utf8')) as Partial<AccountSeed>;
  const list = <T>(value: T[] | undefined, name: string): T[] => {
    if (!Array.isArray(value))
      throw new Error(`${path}: "${name}" must be an array`);
    return value;
  };
  return {
    questionnaire: {
      questions: list(
        parsed.questionnaire?.questions,
        'questionnaire.questions',
      ),
      people: list(parsed.questionnaire?.people, 'questionnaire.people'),
    },
    documentTypes: list(parsed.documentTypes, 'documentTypes'),
    passes: list(parsed.passes, 'passes'),
    pictures: list(parsed.pictures, 'pictures'),
  };
}
