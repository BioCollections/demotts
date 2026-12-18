import { Transform } from 'class-transformer';
import {
  Equals,
  IsEmail,
  IsIn,
  IsOptional,
  IsPhoneNumber,
  IsString,
  Length,
  Matches,
  MaxLength,
} from 'class-validator';

function Text(max: number, required = true): PropertyDecorator {
  return (target, key) => {
    Transform(({ value }: { value: unknown }) =>
      typeof value === 'string' ? value.trim() : value,
    )(target, key);
    IsString()(target, key);
    Length(required ? 1 : 0, max)(target, key);
    Matches(/^[^<>\p{Cc}]*$/u, {
      message: 'Remove invalid characters from $property.',
    })(target, key);
  };
}

export class PostalDto {
  @Matches(/^[1-9]\d{0,7}$/) country!: string;
  @Text(15) @Matches(/^[\p{L}\d -]+$/u) postalCode!: string;
}

export class SignupDto extends PostalDto {
  @Text(50) firstName!: string;
  @Text(50, false) middleName = '';
  @Text(50) lastName!: string;
  @IsIn(['1', '2']) gender!: string;
  @Text(10) birthDate!: string;
  @Text(4) title!: string;
  @Text(50) stageName!: string;
  @Text(50, false) stageName2 = '';
  @Text(50, false) stageName3 = '';
  @Text(50, false) twitter = '';
  @Text(10) agent!: string;
  @Text(10) language!: string;
  @Text(100) address!: string;
  @Text(100, false) address2 = '';
  @Text(60) city!: string;
  @Text(60) state!: string;
  @Matches(/^\+[1-9]\d{7,14}$/, {
    message: 'Enter a mobile number with country code.',
  })
  @IsPhoneNumber(undefined, {
    message: 'Enter a valid international phone number.',
  })
  phone!: string;
  // dp.email is varchar(50).
  @Text(50) @IsEmail({ allow_utf8_local_part: false }) email!: string;
  @Text(50) confirmEmail!: string;
  @IsString() @Length(8, 72) password!: string;
  @IsString() @MaxLength(72) confirmPassword!: string;
  @Equals(true) consent!: boolean;
  // TEMP(captcha): optional while the widget is disabled. Restore to:
  // @IsString() @Length(1, 4000) captchaToken!: string;
  @IsOptional() @IsString() @MaxLength(4000) captchaToken?: string;
}
