import { IsIn, IsInt, IsString, Max, Min } from 'class-validator';
import { FILE_PURPOSES } from '../utils/file-rules.util.js';

export class RequestUploadUrlDto {
  @IsIn([...FILE_PURPOSES])
  purpose!: (typeof FILE_PURPOSES)[number];

  @IsString()
  filename!: string;

  @IsString()
  mime!: string;

  @IsInt()
  @Min(1)
  @Max(20 * 1024 * 1024)
  sizeBytes!: number;
}
