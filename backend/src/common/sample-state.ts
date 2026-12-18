import { Global, Injectable, Module } from '@nestjs/common';
import type { IsoDate } from './dates';

/*
 * Sample data only (ORDER_DATA_DRIVER=memory). The sample dashboard, the
 * sample order profiles and the sample bridge each read their own seed file,
 * so what a sample person does in one place (completes the questionnaire,
 * uploads an ID) is noted here for the others to see. Nothing reads this
 * with the database: there the database is what they share.
 */
export interface SampleProgress {
  /** A questionnaire completed since the backend started, and its expiry. */
  mhqValidUntil?: IsoDate;
  governmentIdExpiresOn?: IsoDate;
  picture?: 'review' | 'approved';
  clearId?: 'requested' | 'installed';
  /** The answers of that questionnaire, as they were sent to be saved. */
  mhqAnswers?: { questionId: number; values: string[] }[];
  mhqAttachment?: boolean;
  /** The account was activated since the backend started. */
  activated?: boolean;
}

/**
 * A talent who signed up on the sample site since the backend started. The
 * sample dashboard, order profiles, activation and questionnaire fall back to
 * this when the person is not in their seed file.
 */
export interface SampleSignup {
  accountId: number;
  email: string;
  firstName: string;
  lastName: string;
  title: string;
  sex: 'Male' | 'Female';
  birthDate: IsoDate;
  stageNames: string[];
  twitter: string | null;
  address: {
    lines: string[];
    city: string;
    state: string;
    postalCode: string;
    country: string;
  };
  countryId: number;
  phone: string;
  /** The agency picked on the form; null for "None". */
  agent: { id: number; name: string } | null;
  language: string;
}

@Injectable()
export class SampleState {
  private readonly progress = new Map<number, SampleProgress>();
  private readonly signups = new Map<number, SampleSignup>();

  get(accountId: number): SampleProgress {
    return this.progress.get(accountId) ?? {};
  }

  note(accountId: number, change: SampleProgress): void {
    this.progress.set(accountId, { ...this.get(accountId), ...change });
  }

  register(person: SampleSignup): void {
    this.signups.set(person.accountId, person);
  }

  signup(accountId: number): SampleSignup | undefined {
    return this.signups.get(accountId);
  }

  allSignups(): SampleSignup[] {
    return [...this.signups.values()];
  }
}

@Global()
@Module({ providers: [SampleState], exports: [SampleState] })
export class SampleStateModule {}
