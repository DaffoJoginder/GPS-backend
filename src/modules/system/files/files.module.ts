import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { FileEntity } from '../../../database/entities/file.entity.js';
import { StorageModule } from '../../../infra/storage/storage.module.js';
import { FilesController } from './files.controller.js';
import { FILES_STORE } from './persistence/files.store.js';
import { TypeOrmFilesStore } from './persistence/typeorm-files.store.js';
import { FilesService } from './services/files.service.js';

@Module({
  imports: [StorageModule, TypeOrmModule.forFeature([FileEntity])],
  controllers: [FilesController],
  providers: [FilesService, { provide: FILES_STORE, useClass: TypeOrmFilesStore }],
  exports: [FilesService],
})
export class FilesModule {}
