import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { BillingDto } from '../../orders/dto/order.dto';
import { PAYMENT_METHODS, type PaymentMethod } from '../../orders/payment';
import { CREDIT_PANELS, MAX_CREDITS_PER_PANEL } from '../credits';
import type { ReportDay } from '../producer';
import { SEARCH_MAX_LENGTH, SEARCH_MIN_LENGTH } from '../search';

export class SearchQueryDto {
  @IsString()
  @MinLength(SEARCH_MIN_LENGTH)
  @MaxLength(SEARCH_MAX_LENGTH)
  q!: string;
}

export class CreditQuantityDto {
  @IsIn(CREDIT_PANELS)
  panel!: number;

  @IsInt()
  @Min(0)
  @Max(MAX_CREDITS_PER_PANEL)
  quantity!: number;
}

export class BuyCreditsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(CREDIT_PANELS.length)
  @ValidateNested({ each: true })
  @Type(() => CreditQuantityDto)
  quantities!: CreditQuantityDto[];

  /** The total the producer saw. The purchase is refused if it differs. */
  @IsInt()
  @Min(0)
  expectedTotalCents!: number;

  @Matches(/^[A-Za-z0-9-]{16,64}$/)
  idempotencyKey!: string;

  /** How the producer is paying. A card when left out. */
  @IsOptional()
  @IsIn(PAYMENT_METHODS)
  paymentMethod?: PaymentMethod;

  /**
   * One-time token from the payment provider's card fields, or the wallet's
   * encrypted payment token as JSON text. Never a card number.
   */
  @IsString()
  @MinLength(1)
  @MaxLength(16384)
  paymentToken!: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => BillingDto)
  billing?: BillingDto;
}

export class ReportScheduleDto {
  /** Classic weekday numbers: 1 is Sunday, 7 is Saturday. */
  @IsArray()
  @ArrayMaxSize(7)
  @ArrayUnique()
  @IsIn([1, 2, 3, 4, 5, 6, 7], { each: true })
  days!: ReportDay[];
}
