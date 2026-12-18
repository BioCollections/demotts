import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  Equals,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUrl,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import type { ShippingMethod } from '../../facilities/availability';
import { PAYMENT_METHODS, type PaymentMethod } from '../payment';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** What the customer has chosen so far. Everything is optional while they are choosing. */
export class SelectionDto {
  @IsOptional()
  @IsInt()
  facilityId?: number;

  @IsOptional()
  @Matches(DATE)
  visitDate?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(12)
  @IsString({ each: true })
  @MaxLength(40, { each: true })
  items?: string[];

  @IsOptional()
  @IsIn(['next-business-day', 'saturday-delivery'])
  shippingMethod?: ShippingMethod;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  couponCode?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  producerCode?: string;
}

/** Who is paying, typed on the card form or given by the wallet. Never card details. */
export class BillingDto {
  @IsString()
  @MaxLength(50)
  firstName!: string;

  @IsString()
  @MaxLength(50)
  lastName!: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  address?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  city?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  state?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  zip?: string;

  @IsOptional()
  @Matches(/^[A-Za-z]{2}$/)
  country?: string;

  @IsOptional()
  @IsString()
  @MaxLength(25)
  phone?: string;
}

export class PlaceOrderDto extends SelectionDto {
  /** The total the customer saw. The order is refused if the price has changed. */
  @IsInt()
  @Min(0)
  expectedTotalCents!: number;

  /** Consent for testing, accepted on this order. */
  @Equals(true, { message: 'Consent for testing is required' })
  consent!: boolean;

  @Matches(/^[A-Za-z0-9-]{16,64}$/)
  idempotencyKey!: string;

  /** How the customer is paying. A card when left out. */
  @IsOptional()
  @IsIn(PAYMENT_METHODS)
  paymentMethod?: PaymentMethod;

  /**
   * One-time token from the payment provider's card fields, or the wallet's
   * encrypted payment token as JSON text.
   */
  @IsOptional()
  @IsString()
  @MaxLength(16384)
  paymentToken?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => BillingDto)
  billing?: BillingDto;

  @IsIn([0, 7, 14, 30])
  reminderDays!: number;

  @ValidateIf((dto: PlaceOrderDto) => dto.agentId !== null)
  @IsOptional()
  @IsInt()
  agentId?: number | null;
}

export class ApplePaySessionDto {
  /** The address Apple's sheet gave the browser. Only Apple's own hosts are called. */
  @IsUrl({ protocols: ['https'], require_protocol: true })
  @MaxLength(500)
  validationUrl!: string;
}

export class AvailabilityQueryDto {
  @Matches(DATE)
  from!: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(62)
  days!: number;

  /** Set when a producer code is on the order: it pays for next-business-day shipping only. */
  @IsOptional()
  @IsIn(['1'])
  producerCode?: string;
}
