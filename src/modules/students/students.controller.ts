import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { RequireModules } from '../../common/decorators/require-module.decorator.js';
import { RequirePermissions } from '../../common/decorators/permissions.decorator.js';
import { TenantOnlyGuard } from '../../common/guards/tenant-only.guard.js';
import { TenantPermissions } from '../../common/constants/permissions.js';
import type { AuthenticatedUser } from '../../common/types/authenticated-user.js';
import { CreateLeaveDto } from './dto/create-leave.dto.js';
import { CreateStudentDto } from './dto/create-student.dto.js';
import { LinkGuardianDto } from './dto/link-guardian.dto.js';
import { ListStudentsDto } from './dto/list-students.dto.js';
import { UpdateStudentDto } from './dto/update-student.dto.js';
import { UpdateTransportAssignmentDto } from './dto/update-transport-assignment.dto.js';
import { GuardiansService } from './services/guardians.service.js';
import { LeavesService } from './services/leaves.service.js';
import { StudentImportService } from './services/student-import.service.js';
import { StudentsService } from './services/students.service.js';
import { TransportAssignmentService } from './services/transport-assignment.service.js';

@UseGuards(TenantOnlyGuard)
@RequireModules('passengers')
@Controller(['students', 'passengers'])
export class StudentsController {
  constructor(
    private readonly students: StudentsService,
    private readonly guardians: GuardiansService,
    private readonly transport: TransportAssignmentService,
    private readonly leaves: LeavesService,
    private readonly imports: StudentImportService,
  ) {}

  /** student.view / parent-of-child is an OR — checked in the service. */
  @Get()
  list(@Query() query: ListStudentsDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.students.list(query, actor);
  }

  @RequirePermissions(TenantPermissions.STUDENT_MANAGE)
  @Post()
  create(@Body() dto: CreateStudentDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.students.create(dto, actor);
  }

  @RequirePermissions(TenantPermissions.STUDENT_IMPORT)
  @Post('import')
  @UseInterceptors(FileInterceptor('file'))
  import(
    @UploadedFile() file: Express.Multer.File | undefined,
    @Query('schoolId') schoolId: string,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    if (!file) throw new BadRequestException('file is required');
    return this.imports.startImport(file.buffer.toString('utf-8'), schoolId, actor);
  }

  @Get(':id')
  detail(@Param('id') id: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.students.detail(id, actor);
  }

  @RequirePermissions(TenantPermissions.STUDENT_MANAGE)
  @Patch(':id')
  update(@Param('id') id: string, @Body() dto: UpdateStudentDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.students.update(id, dto, actor);
  }

  @RequirePermissions(TenantPermissions.STUDENT_MANAGE)
  @Delete(':id')
  remove(@Param('id') id: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.students.remove(id, actor);
  }

  @Get(':id/guardians')
  listGuardians(@Param('id') id: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.guardians.list(id, actor);
  }

  @RequirePermissions(TenantPermissions.STUDENT_MANAGE)
  @Post(':id/guardians')
  linkGuardian(@Param('id') id: string, @Body() dto: LinkGuardianDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.guardians.link(id, dto, actor);
  }

  @RequirePermissions(TenantPermissions.STUDENT_MANAGE)
  @Delete(':id/guardians/:guardianId')
  unlinkGuardian(
    @Param('id') id: string,
    @Param('guardianId') guardianId: string,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.guardians.unlink(id, guardianId, actor);
  }

  @Get(':id/transport')
  async getTransport(@Param('id') id: string, @CurrentUser() actor: AuthenticatedUser) {
    await this.students.loadVisible(id, actor);
    return this.transport.get(id, actor);
  }

  @RequirePermissions(TenantPermissions.STUDENT_MANAGE)
  @Put(':id/transport')
  async replaceTransport(
    @Param('id') id: string,
    @Body() dto: UpdateTransportAssignmentDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    await this.students.loadVisible(id, actor);
    return this.transport.replace(id, dto, actor);
  }

  @RequirePermissions(TenantPermissions.STUDENT_VIEW)
  @Get(':id/leaves')
  listLeaves(@Param('id') id: string) {
    return this.leaves.list(id);
  }

  @RequirePermissions(TenantPermissions.STUDENT_MANAGE)
  @Post(':id/leaves')
  addLeave(@Param('id') id: string, @Body() dto: CreateLeaveDto) {
    return this.leaves.create(id, dto);
  }
}
