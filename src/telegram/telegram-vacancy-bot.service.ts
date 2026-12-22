import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { Bot, InlineKeyboard } from 'grammy';
import { join } from 'node:path';
import type { VacancyEventSummary } from '../vacancy-events/vacancy-event.js';
import { ActivationStore, type Activation } from './activation-store.js';
import { EventStats } from './event-stats.js';
import { vacancyMessage } from './vacancy-message.js';

export function readTelegramConfig(env: NodeJS.ProcessEnv): { token: string; ownerId: number; dataDir: string } {
  const token = env.TELEGRAM_BOT_TOKEN?.trim();
  if (!token || !/^\d+:[\w-]+$/.test(token)) throw new Error('TELEGRAM_BOT_TOKEN is required and must be valid');
  const rawId = env.ADMIN_USER_ID?.trim();
  if (!rawId || !/^\d+$/.test(rawId)) throw new Error('ADMIN_USER_ID must be a positive Telegram user ID');
  const ownerId = Number(rawId);
  if (!Number.isSafeInteger(ownerId) || ownerId <= 0) throw new Error('ADMIN_USER_ID must be a positive Telegram user ID');
  return { token, ownerId, dataDir: env.DATA_DIR?.trim() || './data' };
}

@Injectable()
export class TelegramVacancyBot implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(TelegramVacancyBot.name);
  private readonly config = readTelegramConfig(process.env);
  private readonly store = new ActivationStore(join(this.config.dataDir, 'activation.json'));
  readonly bot = new Bot(this.config.token, { client: { timeoutSeconds: 60 } });
  private activation: Activation | null = null;
  private discovered = true;
  private updated = true;
  private polling: Promise<void> | null = null;

  constructor(private readonly stats: EventStats) {
    this.bot.use(async (ctx, next) => {
      if (ctx.from?.id !== this.config.ownerId || ctx.chat?.type !== 'private' || ctx.chat.id !== this.config.ownerId) {
        if (ctx.callbackQuery) await ctx.answerCallbackQuery({ text: 'Доступ запрещён', show_alert: true });
        else if (ctx.chat?.type === 'private') await ctx.reply('Доступ запрещён');
        return;
      }
      await next();
    });
    this.bot.command('start', async (ctx) => {
      if (this.activation === null) this.activation = await this.store.save(this.config.ownerId, ctx.chat.id);
      await this.bot.api.setMyCommands([
        { command: 'start', description: 'Меню' },
        { command: 'settings', description: 'Настройки уведомлений' },
        { command: 'stats', description: 'Статистика событий' },
      ], { scope: { type: 'chat', chat_id: ctx.chat.id } });
      await ctx.reply('Рассылка вакансий включена.', { reply_markup: new InlineKeyboard().text('Настройки', 'settings').text('Статистика', 'stats') });
    });
    this.bot.command('settings', async (ctx) => { await ctx.reply(this.settingsText(), { reply_markup: this.settingsKeyboard() }); });
    this.bot.command('stats', async (ctx) => { await ctx.reply(this.statsText()); });
    this.bot.callbackQuery('settings', async (ctx) => {
      await ctx.answerCallbackQuery();
      await ctx.reply(this.settingsText(), { reply_markup: this.settingsKeyboard() });
    });
    this.bot.callbackQuery('stats', async (ctx) => { await ctx.answerCallbackQuery(); await ctx.reply(this.statsText()); });
    this.bot.callbackQuery(/^toggle:(discovered|updated)$/, async (ctx) => {
      if (ctx.match[1] === 'discovered') this.discovered = !this.discovered;
      else this.updated = !this.updated;
      await ctx.answerCallbackQuery();
      await ctx.editMessageText(this.settingsText(), { reply_markup: this.settingsKeyboard() });
    });
    this.bot.catch(() => this.logger.error('Telegram update failed'));
  }

  async onModuleInit(): Promise<void> {
    this.activation = await this.store.load(this.config.ownerId);
    this.polling = this.bot.start().catch(() => this.logger.error('Telegram polling stopped unexpectedly'));
  }

  async onModuleDestroy(): Promise<void> {
    if (this.bot.isRunning()) await this.bot.stop();
    await this.polling;
  }

  async handle(event: VacancyEventSummary, publishedAt: Date): Promise<void> {
    this.stats.record(event);
    if (this.activation === null || publishedAt.getTime() <= this.activation.activatedAt ||
      (event.type === 'vacancy.discovered' ? !this.discovered : !this.updated)) return;
    try {
      await this.bot.api.sendMessage(this.activation.chatId, vacancyMessage(event), { parse_mode: 'HTML' });
    } catch {
      throw new Error('Telegram delivery failed');
    }
  }

  private settingsText(): string {
    return `Уведомления о вакансиях\nНовые вакансии: ${this.discovered ? 'включены' : 'выключены'}\nОбновления: ${this.updated ? 'включены' : 'выключены'}`;
  }

  private settingsKeyboard(): InlineKeyboard {
    return new InlineKeyboard()
      .text(`${this.discovered ? '✅' : '❌'} Новые вакансии`, 'toggle:discovered').row()
      .text(`${this.updated ? '✅' : '❌'} Обновления`, 'toggle:updated');
  }

  private statsText(): string {
    const lines = ['Статистика событий'];
    for (const window of this.stats.snapshot()) lines.push(`${window.hours} ч: новые ${window.discovered}, обновления ${window.updated}`);
    lines.push(`Учёт с ${new Date(this.stats.startedAt).toLocaleString('ru-RU', { timeZone: 'Europe/Moscow' })} МСК (после запуска сервиса).`);
    return lines.join('\n');
  }
}
