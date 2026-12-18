import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  Length,
  MaxLength,
  MinLength,
} from 'class-validator';
import { ACCOUNT_KINDS, type AccountKind } from '../../site/sites';
import { PASSWORD_MIN_LENGTH } from '../password';

const normalizeEmail = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;

class AccountRef {
  @Transform(normalizeEmail)
  @IsEmail({}, { message: 'Enter a valid email address.' })
  @MaxLength(254)
  email!: string;

  /** Defaults to the site's first login kind. */
  @IsOptional()
  @IsIn(ACCOUNT_KINDS)
  kind?: AccountKind;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  captchaToken?: string;
}

export class LoginDto extends AccountRef {
  @IsString()
  @MinLength(1, { message: 'Enter your password.' })
  @MaxLength(200)
  password!: string;
}

export class ForgotPasswordDto extends AccountRef {}

export class ResetTokenDto {
  @IsString()
  @Length(20, 200)
  token!: string;
}

export class ResetPasswordDto extends ResetTokenDto {
  @IsString()
  @MinLength(PASSWORD_MIN_LENGTH, {
    message: `Use at least ${PASSWORD_MIN_LENGTH} characters.`,
  })
  @MaxLength(200)
  password!: string;
}
