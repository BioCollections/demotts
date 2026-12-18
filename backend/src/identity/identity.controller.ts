import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Post,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { CurrentSession } from '../auth/session.guard';
import type { SessionRecord } from '../auth/session.types';
import { CONTENT_TYPE } from '../classic/images';
import { CurrentSite } from '../site/site.guard';
import type { Site } from '../site/sites';
import { IdentityService, UPLOAD_MAX_BYTES } from './identity.service';

type Upload = { buffer: Buffer; size: number } | undefined;

/** One picture per request, held in memory, a little over the largest allowed. */
const onePicture = () =>
  FileInterceptor('image', {
    limits: {
      fileSize: UPLOAD_MAX_BYTES + 1,
      files: 1,
      fields: 4,
      fieldSize: 1024,
    },
  });

/**
 * Government ID, profile picture and Clear ID of the signed-in talent
 * (classic govidpicture.asp, picture.asp, ttsid.asp, install_passkit.asp).
 * The account never comes from the request.
 */
@Controller('identity')
export class IdentityController {
  constructor(private readonly identity: IdentityService) {}

  @Get('government-id')
  @Header('Cache-Control', 'private, no-store')
  governmentId(
    @CurrentSite() site: Site,
    @CurrentSession() session: SessionRecord,
  ) {
    return this.identity.governmentId(site, session.user);
  }

  @Post('government-id')
  @HttpCode(200)
  @UseInterceptors(onePicture())
  uploadGovernmentId(
    @CurrentSite() site: Site,
    @CurrentSession() session: SessionRecord,
    @Body() body: Record<string, unknown>,
    @UploadedFile() file: Upload,
  ) {
    const documentTypeId = Number(body?.documentTypeId);
    if (!Number.isSafeInteger(documentTypeId) || documentTypeId <= 0) {
      throw new BadRequestException({
        code: 'GOVERNMENT_ID_DOCUMENT_TYPE',
        message: 'Please choose the type of document.',
      });
    }
    return this.identity.uploadGovernmentId(
      site,
      session.user,
      documentTypeId,
      file,
    );
  }

  @Post('government-id/expiry')
  @HttpCode(200)
  confirmGovernmentId(
    @CurrentSite() site: Site,
    @CurrentSession() session: SessionRecord,
    @Body() body: Record<string, unknown>,
  ) {
    return this.identity.confirmGovernmentId(site, session.user, {
      expiresOn: typeof body?.expiresOn === 'string' ? body.expiresOn : '',
      idNumber: typeof body?.idNumber === 'string' ? body.idNumber : undefined,
    });
  }

  @Get('picture')
  @Header('Cache-Control', 'private, no-store')
  pictureView(
    @CurrentSite() site: Site,
    @CurrentSession() session: SessionRecord,
  ) {
    return this.identity.pictureView(site, session.user);
  }

  // Never kept by the browser: the address is the same for everyone, so a
  // kept copy would be shown to the next person who signs in on that computer.
  @Get('picture/image')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  async picture(
    @CurrentSite() site: Site,
    @CurrentSession() session: SessionRecord,
  ) {
    const picture = await this.identity.picture(site, session.user);
    return new StreamableFile(picture.bytes, {
      type: CONTENT_TYPE[picture.kind],
      disposition: 'inline',
      length: picture.bytes.length,
    });
  }

  @Post('picture')
  @HttpCode(200)
  @UseInterceptors(onePicture())
  uploadPicture(
    @CurrentSite() site: Site,
    @CurrentSession() session: SessionRecord,
    @UploadedFile() file: Upload,
  ) {
    return this.identity.uploadPicture(site, session.user, file);
  }

  @Get('clear-id')
  @Header('Cache-Control', 'private, no-store')
  clearId(@CurrentSite() site: Site, @CurrentSession() session: SessionRecord) {
    return this.identity.clearId(site, session.user);
  }

  @Post('clear-id/request')
  @HttpCode(200)
  requestClearId(
    @CurrentSite() site: Site,
    @CurrentSession() session: SessionRecord,
  ) {
    return this.identity.requestClearId(site, session.user);
  }

  @Post('clear-id/install')
  @HttpCode(200)
  installClearId(
    @CurrentSite() site: Site,
    @CurrentSession() session: SessionRecord,
  ) {
    return this.identity.installClearId(site, session.user);
  }
}
