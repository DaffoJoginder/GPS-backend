import { IsIn, IsISO8601, IsOptional, IsString, IsUrl } from 'class-validator';

/** FLT-08 (P2). */
export class CreateVehicleDocumentDto {
  @IsIn(['RC', 'INSURANCE', 'FITNESS', 'PUC', 'PERMIT'])
  type!: 'RC' | 'INSURANCE' | 'FITNESS' | 'PUC' | 'PERMIT';

  @IsString()
  documentNumber!: string;

  @IsOptional() @IsISO8601()
  issuedAt?: string;

  @IsISO8601()
  expiresAt!: string;

  @IsOptional() @IsUrl()
  fileUrl?: string;
}
