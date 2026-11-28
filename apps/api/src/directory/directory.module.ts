import { Module } from '@nestjs/common';
import { DirectoryController } from './directory.controller';
import { RatesController } from './rates.controller';
import { DirectoryService } from './directory.service';

@Module({ controllers: [DirectoryController, RatesController], providers: [DirectoryService] })
export class DirectoryModule {}
