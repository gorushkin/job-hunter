import { Module } from '@nestjs/common';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { VacancyConsumerService } from './vacancy-events/vacancy-consumer.service.js';

@Module({
  imports: [],
  controllers: [AppController],
  providers: [AppService, VacancyConsumerService],
})
export class AppModule {}
