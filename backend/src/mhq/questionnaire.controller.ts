import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { CurrentSession } from '../auth/session.guard';
import type { SessionRecord } from '../auth/session.types';
import { CurrentSite } from '../site/site.guard';
import type { Site } from '../site/sites';
import { ATTACHMENT_MAX_BYTES } from './questionnaire';
import { parseAnswers, QuestionnaireService } from './questionnaire.service';

/**
 * The Medical History Questionnaire (classic mhq.asp and mhqupload.asp).
 * Both routes work on the signed-in talent only.
 */
@Controller('questionnaire')
export class QuestionnaireController {
  constructor(private readonly questionnaire: QuestionnaireService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  view(@CurrentSite() site: Site, @CurrentSession() session: SessionRecord) {
    return this.questionnaire.view(site, session.user);
  }

  /** A form with the answers as JSON in `answers`, and the optional file. */
  @Post()
  @HttpCode(200)
  @UseInterceptors(
    FileInterceptor('attachment', {
      limits: {
        // One over, so a file that is too large is told so by the service.
        fileSize: ATTACHMENT_MAX_BYTES + 1,
        files: 1,
        fields: 4,
        fieldSize: 256 * 1024,
      },
    }),
  )
  save(
    @CurrentSite() site: Site,
    @CurrentSession() session: SessionRecord,
    @Body() body: Record<string, unknown>,
    @UploadedFile() file: { buffer: Buffer; size: number } | undefined,
  ) {
    return this.questionnaire.save(
      site,
      session.user,
      {
        accepted: body?.accepted === 'true' || body?.accepted === true,
        answers: parseAnswers(body?.answers),
      },
      file,
    );
  }
}
