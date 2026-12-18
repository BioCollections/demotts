import { ConfigService } from '@nestjs/config';
import type { SessionUser } from '../auth/session.types';
import { AccountBridge, BridgeError } from '../classic/account-bridge';
import {
  SampleAccountBridge,
  samplePng,
} from '../classic/sample-account-bridge';
import { loadAccountSeed } from '../common/account-seed';
import { SampleState } from '../common/sample-state';
import {
  loadDashboardSeed,
  MemoryDashboard,
} from '../dashboard/memory-dashboard';
import { loadOrderSeed, MemoryProfiles } from '../orders/memory-order-data';
import { orderBlockers } from '../orders/orders.service';
import type { Site } from '../site/sites';
import { MemoryQuestionnaire } from './memory-questionnaire';
import {
  parseAnswers,
  QuestionnaireService,
  type AnswerInput,
} from './questionnaire.service';

const TODAY = '2026-12-17';
const site = (id: 'tts' | 'ikms') => ({ id }) as Site;
const talent = (accountId: number): SessionUser => ({
  kind: 'talent',
  accountId,
  email: 'someone@example.test',
  firstName: 'Sample',
  lastName: 'Person',
});
const NO_MHQ = 900007;

/** Every sample question answered, the way the page sends it. */
const COMPLETE: AnswerInput[] = [
  { questionId: 8, special: 'not-applicable' },
  { questionId: 12, optionIds: [2] },
  { questionId: 13, special: 'none' },
  { questionId: 15, optionIds: [15] },
  { questionId: 16, special: 'not-applicable' },
  { questionId: 19, optionIds: [17] },
  { questionId: 20, special: 'not-applicable' },
  { questionId: 23, optionIds: [32] },
  { questionId: 25, optionIds: [40, 41] },
];

function setup(bridge?: (sample: SampleAccountBridge) => AccountBridge) {
  const state = new SampleState();
  const seed = loadAccountSeed(new ConfigService({}));
  const dashboard = new MemoryDashboard(
    loadDashboardSeed('dev-dashboard-data.json'),
    'America/New_York',
    () => TODAY,
    state,
  );
  const profiles = new MemoryProfiles(
    loadOrderSeed('dev-order-data.json'),
    state,
  );
  const sample = new SampleAccountBridge(state, seed.pictures, () => TODAY);
  const service = new QuestionnaireService(
    new MemoryQuestionnaire(seed.questionnaire, state),
    dashboard,
    bridge ? bridge(sample) : sample,
    profiles,
  );
  return { service, state, dashboard, profiles, sample };
}

describe('Medical History Questionnaire', () => {
  it('shows the form to someone without one, in their language on TTS only', async () => {
    const { service } = setup();
    const view = await service.view(site('tts'), talent(NO_MHQ));
    expect(view.status).toBe('none');
    expect(view.canSave).toBe(true);
    expect(view.language).toBe('es');
    expect(view.questions.map((question) => question.id)).toEqual([
      8, 12, 13, 15, 16, 19, 20, 23, 25,
    ]);
    expect(view.questions[1].text).toBe('¿Ha tenido sífilis alguna vez?');
    // Classic mhq.asp: a male person starts with N/A on question 8.
    expect(view.questions[0].preset).toBe('not-applicable');
    expect(view.attachment.afterQuestionId).toBe(13);

    const ikms = await service.view(site('ikms'), talent(NO_MHQ));
    expect(ikms.language).toBe('en');
    expect(ikms.questions[1].text).toBe('Have you ever had syphilis?');
  });

  it('is for talents only', async () => {
    const { service } = setup();
    await expect(
      service.view(site('tts'), { ...talent(900004), kind: 'producer' }),
    ).rejects.toMatchObject({ status: 403 });
  });

  it('refuses a questionnaire that is not complete or not its own', async () => {
    const { service, state } = setup();
    const save = (answers: AnswerInput[], accepted = true) =>
      service.save(
        site('tts'),
        talent(NO_MHQ),
        { accepted, answers },
        undefined,
      );

    await expect(save(COMPLETE, false)).rejects.toMatchObject({
      response: { code: 'MHQ_NOTICE_NOT_ACCEPTED' },
    });
    await expect(save(COMPLETE.slice(1))).rejects.toMatchObject({
      response: { code: 'MHQ_INCOMPLETE', questions: [8] },
    });
    // An option of another question, two answers to a one-answer question,
    // "None" where the question does not offer it, and an unknown question.
    for (const wrong of [
      { questionId: 12, optionIds: [17] },
      { questionId: 12, optionIds: [1, 2] },
      { questionId: 8, special: 'none' as const },
      { questionId: 12, text: 'No' },
    ]) {
      await expect(
        save(
          COMPLETE.map((answer) =>
            answer.questionId === wrong.questionId ? wrong : answer,
          ),
        ),
      ).rejects.toMatchObject({ response: { code: 'MHQ_INCOMPLETE' } });
    }
    await expect(
      save([...COMPLETE, { questionId: 999, text: 'x' }]),
    ).rejects.toMatchObject({ response: { code: 'MHQ_INVALID' } });
    await expect(
      save(
        COMPLETE.map((answer) =>
          answer.questionId === 13
            ? { questionId: 13, text: 'x'.repeat(1001) }
            : answer,
        ),
      ),
    ).rejects.toMatchObject({ response: { code: 'MHQ_INCOMPLETE' } });
    expect(state.get(NO_MHQ).mhqValidUntil).toBeUndefined();
  });

  it('takes documentation only when the file is what it claims to be', async () => {
    const { service } = setup();
    const save = (buffer: Buffer) =>
      service.save(
        site('tts'),
        talent(NO_MHQ),
        { accepted: true, answers: COMPLETE },
        { buffer, size: buffer.length },
      );
    await expect(
      save(Buffer.from('<% Response.Write "x" %>')),
    ).rejects.toMatchObject({ response: { code: 'MHQ_ATTACHMENT_TYPE' } });
    await expect(
      save(Buffer.from('GIF89a' + 'x'.repeat(40))),
    ).rejects.toMatchObject({ response: { code: 'MHQ_ATTACHMENT_TYPE' } });
    await expect(
      save(Buffer.concat([samplePng(2, 2), Buffer.alloc(2 * 1024 * 1024)])),
    ).rejects.toMatchObject({ status: 413 });
    await expect(save(samplePng(2, 2))).resolves.toEqual({ status: 'valid' });
  });

  it('saves, and from then on ordering is open and the form is closed', async () => {
    const { service, dashboard, profiles, state } = setup();
    const before = await profiles.get('tts', NO_MHQ);
    expect(orderBlockers(before!).map(({ code }) => code)).toEqual([
      'MHQ_REQUIRED',
    ]);

    await service.save(
      site('tts'),
      talent(NO_MHQ),
      { accepted: true, answers: COMPLETE },
      undefined,
    );
    // Stored the way classic stores them: the words, or the option ids.
    expect(state.get(NO_MHQ).mhqAnswers).toEqual([
      { questionId: 8, values: ['N/A No Aplica'] },
      { questionId: 12, values: ['2'] },
      { questionId: 13, values: ['Ninguno'] },
      { questionId: 15, values: ['15'] },
      { questionId: 16, values: ['N/A No Aplica'] },
      { questionId: 19, values: ['17'] },
      { questionId: 20, values: ['N/A No Aplica'] },
      { questionId: 23, values: ['32'] },
      { questionId: 25, values: ['40', '41'] },
    ]);
    expect((await dashboard.person('tts', NO_MHQ))?.mhq.status).toBe('valid');
    expect(orderBlockers((await profiles.get('tts', NO_MHQ))!)).toEqual([]);

    const view = await service.view(site('tts'), talent(NO_MHQ));
    expect(view.status).toBe('valid');
    expect(view.canSave).toBe(false);
    expect(view.questions[8].answer).toEqual({
      text: 'Hepatitis A, Hepatitis B',
      optionIds: [40, 41],
    });
    await expect(
      service.save(
        site('tts'),
        talent(NO_MHQ),
        { accepted: true, answers: COMPLETE },
        undefined,
      ),
    ).rejects.toMatchObject({ status: 409 });
  });

  it('counts a questionnaire the classic page stored before it failed', async () => {
    class FailsAfterStoring extends AccountBridge {
      constructor(private readonly sample: SampleAccountBridge) {
        super();
      }
      availableOn = () => true;
      async saveQuestionnaire(
        ...args: Parameters<AccountBridge['saveQuestionnaire']>
      ) {
        await this.sample.saveQuestionnaire(...args);
        throw new BridgeError('PDF failed');
      }
      uploadGovernmentId = () => Promise.reject(new Error('unused'));
      confirmGovernmentId = () => Promise.reject(new Error('unused'));
      pictureInfo = () => Promise.reject(new Error('unused'));
      picture = () => Promise.reject(new Error('unused'));
      uploadPicture = () => Promise.reject(new Error('unused'));
      requestClearId = () => Promise.reject(new Error('unused'));
    }
    const { service } = setup((sample) => new FailsAfterStoring(sample));
    await expect(
      service.save(
        site('tts'),
        talent(NO_MHQ),
        { accepted: true, answers: COMPLETE },
        undefined,
      ),
    ).resolves.toEqual({ status: 'valid' });
  });

  it('reads what the page sent without trusting its shape', () => {
    expect(
      parseAnswers(JSON.stringify([{ questionId: 12, optionIds: [2] }])),
    ).toEqual([{ questionId: 12, optionIds: [2] }]);
    for (const bad of [
      undefined,
      'not json',
      '{"questionId":1}',
      '[{"questionId":"12"}]',
      '[{"questionId":12,"optionIds":["2"]}]',
      '[{"questionId":12,"special":"all"}]',
      '[{"questionId":12,"text":5}]',
    ]) {
      expect(() => parseAnswers(bad)).toThrow();
    }
  });
});
