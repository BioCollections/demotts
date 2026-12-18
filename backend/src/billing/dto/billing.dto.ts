import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { TERMS_CONTEXTS, type TermsContext } from '../billing';

export class AcceptTermsDto {
  /** What the person was doing when they agreed (kept with the agreement). */
  @IsIn(TERMS_CONTEXTS)
  context!: TermsContext;
}

/**
 * Whose card it is: what the site's card form asks for (the same as on the
 * order page). The processor checks the address and ZIP when it validates the
 * card. The classic page also asks for city, state and phone
 * (membership.asp 596); they are taken when given.
 */
export class CardBillingDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  firstName!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  lastName!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  address!: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  city?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  state?: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(20)
  zip!: string;

  @Matches(/^[A-Za-z]{2}$/)
  country!: string;

  @IsOptional()
  @IsString()
  @MaxLength(25)
  phone?: string;
}

export class AddCardDto {
  /** The one-time token the processor's script gave the browser. Never a card number. */
  @IsString()
  @IsNotEmpty()
  @MaxLength(8192)
  paymentToken!: string;

  @ValidateNested()
  @Type(() => CardBillingDto)
  billing!: CardBillingDto;

  /** The card's last four digits, in case the processor does not say. */
  @IsOptional()
  @Matches(/^\d{4}$/)
  last4?: string;
}

export class JoinDto {
  @IsInt()
  @Min(1)
  planId!: number;

  /** The monthly price the person saw. Refused if the plan's price has changed. */
  @IsInt()
  @Min(0)
  expectedPriceCents!: number;
}

export class CancelDto {
  @IsInt()
  @Min(1)
  reasonId!: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}
