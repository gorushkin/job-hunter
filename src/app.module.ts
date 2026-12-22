import { Module } from '@nestjs/common';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { VacancyConsumerService } from './vacancy-events/vacancy-consumer.service.js';
import { EventStats } from './telegram/event-stats.js';
import { TelegramVacancyBot } from './telegram/telegram-vacancy-bot.service.js';

@Module({
  imports: [],
  controllers: [AppController],
  providers: [AppService, EventStats, TelegramVacancyBot, VacancyConsumerService],
})
export class AppModule {}
