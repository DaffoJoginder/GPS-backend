import { Body, Controller, Get, Param, Post, Put, Query, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import { CurrentUser } from '../../../common/decorators/current-user.decorator.js';
import { Public } from '../../../common/decorators/public.decorator.js';
import { RequirePermissions } from '../../../common/decorators/permissions.decorator.js';
import { TenantOnlyGuard } from '../../../common/guards/tenant-only.guard.js';
import { TenantPermissions } from '../../../common/constants/permissions.js';
import type { AuthenticatedUser } from '../../../common/types/authenticated-user.js';
import { ConfirmFileDto } from './dto/confirm-file.dto.js';
import { ListFilesDto } from './dto/list-files.dto.js';
import { RequestUploadUrlDto } from './dto/request-upload-url.dto.js';
import { FilesService } from './services/files.service.js';

@Controller('files')
export class FilesController {
  constructor(private readonly files: FilesService) {}

  @UseGuards(TenantOnlyGuard)
  @RequirePermissions(TenantPermissions.ORG_SETTINGS_MANAGE)
  @Get()
  list(@Query() query: ListFilesDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.files.list(query, actor);
  }

  @UseGuards(TenantOnlyGuard)
  @RequirePermissions(TenantPermissions.ORG_SETTINGS_MANAGE)
  @Post('upload-url')
  uploadUrl(@Body() dto: RequestUploadUrlDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.files.requestUploadUrl(dto, actor);
  }

  @UseGuards(TenantOnlyGuard)
  @RequirePermissions(TenantPermissions.ORG_SETTINGS_MANAGE)
  @Post('confirm')
  confirm(@Body() dto: ConfirmFileDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.files.confirm(dto, actor);
  }

  @UseGuards(TenantOnlyGuard)
  @RequirePermissions(TenantPermissions.ORG_SETTINGS_MANAGE)
  @Get(':id/download-url')
  downloadUrl(@Param('id') id: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.files.downloadUrl(id, actor);
  }

  @Public()
  @Put('raw/:token')
  receive(@Param('token') token: string, @Req() req: Request) {
    return this.readBody(req).then((body) => this.files.receive(token, body, req.headers['content-type']));
  }

  @Public()
  @Get('download/:token')
  download(@Param('token') token: string, @Res() res: Response) {
    return this.files.streamDownload(token, res);
  }

  private readBody(req: Request) {
    return new Promise<Buffer>((resolve, reject) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
      req.on('end', () => resolve(Buffer.concat(chunks)));
      req.on('error', reject);
    });
  }
}
