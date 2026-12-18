import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEmail,
  IsInt,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';

export class Missing {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ArrayUnique()
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(2147483647, { each: true })
  ids!: number[];
}
export class Social {
  @Matches(/^(?:@[A-Za-z0-9_]{1,15})?$/) handle!: string;
}
export class Advice {
  /** Spaces are allowed as typed from the airway bill and removed before use. */
  @Matches(/^(?=(?:[ -]*[A-Za-z0-9]){6})[A-Za-z0-9 -]{6,40}$/) waybill!: string;
}
export class Label {
  @IsBoolean() saturday!: boolean;
}
export class Credentials {
  @IsString() @MaxLength(128) current!: string;
  @IsString() @MaxLength(72) password!: string;
}
const field = /^[^\p{Cc}]{0,120}$/u;
const needed = /^(?=.*\S)[^\p{Cc}]{1,120}$/u;
const fee = /^\d{1,5}(?:\.\d{1,2})?$/;
export class Changes {
  @Matches(needed) company!: string;
  @Matches(needed) contact!: string;
  @Matches(needed) street!: string;
  @Matches(field) street2!: string;
  @Matches(needed) city!: string;
  @Matches(field) state!: string;
  @Matches(field) zip!: string;
  @Matches(needed) country!: string;
  @Matches(needed) phone!: string;
  @Matches(field) fax!: string;
  @IsEmail() @MaxLength(100) email!: string;
  @ValidateIf((_, v) => v !== '') @IsEmail() @MaxLength(100) email2!: string;
  @ValidateIf((_, v) => v !== '') @IsEmail() @MaxLength(100) email3!: string;
  @Matches(fee) draw!: string;
  @Matches(fee) throatFee!: string;
  @Matches(fee) rectalFee!: string;
  @IsBoolean() throat!: boolean;
  @IsBoolean() rectal!: boolean;
  @IsBoolean() appointment!: boolean;
  @IsArray()
  @ArrayMaxSize(7)
  @Matches(/^(?:N\/A|(?:[01]\d|2[0-3]):[0-5]\d-(?:[01]\d|2[0-3]):[0-5]\d)$/, {
    each: true,
  })
  hours!: string[];
}
