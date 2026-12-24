import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { Bot, GrammyError, InlineKeyboard } from 'grammy';
import { join } from 'node:path';
import type { VacancyEventSummary } from '../vacancy-events/vacancy-event.js';
import { ActivationStore, type Activation } from './activation-store.js';
import { EventStats } from './event-stats.js';
import { MessageJournal, type TrackedMessage } from './message-journal.js';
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
  private readonly journal = new MessageJournal(join(this.config.dataDir, 'messages.json'), this.config.ownerId);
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
      if (ctx.message) await this.journal.record(ctx.message.message_id, ctx.message.date * 1000);
      const callbackMessage = ctx.callbackQuery?.message;
      if (callbackMessage?.date) await this.journal.record(callbackMessage.message_id, callbackMessage.date * 1000);
      await next();
    });
    this.bot.command('start', async (ctx) => {
      if (this.activation === null) this.activation = await this.store.save(this.config.ownerId, ctx.chat.id);
      await this.setOwnerCommands();
      await this.trackSent(await ctx.reply('Рассылка вакансий включена.', { reply_markup: new InlineKeyboard().text('Настройки', 'settings').text('Статистика', 'stats') }));
    });
    this.bot.command('settings', async (ctx) => { await this.trackSent(await ctx.reply(this.settingsText(), { reply_markup: this.settingsKeyboard() })); });
    this.bot.command('stats', async (ctx) => { await this.trackSent(await ctx.reply(this.statsText())); });
    this.bot.command('clean', async () => { await this.clearChat(); });
    this.bot.callbackQuery('settings', async (ctx) => {
      await ctx.answerCallbackQuery();
      await this.trackSent(await ctx.reply(this.settingsText(), { reply_markup: this.settingsKeyboard() }));
    });
    this.bot.callbackQuery('stats', async (ctx) => { await ctx.answerCallbackQuery(); await this.trackSent(await ctx.reply(this.statsText())); });
    this.bot.callbackQuery('clear-chat', async (ctx) => {
      await ctx.answerCallbackQuery();
      await this.clearChat();
    });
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
    if (this.activation !== null) {
      try { await this.setOwnerCommands(); }
      catch (error) { this.logger.warn(`Telegram commands update failed: ${error instanceof Error ? error.message : String(error)}`); }
    }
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
      await this.trackSent(await this.bot.api.sendMessage(this.activation.chatId, vacancyMessage(event), {
        parse_mode: 'HTML', link_preview_options: { is_disabled: true },
      }));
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

  private async trackSent(message: { message_id: number; date: number }): Promise<void> {
    if (Number.isSafeInteger(message.message_id) && Number.isFinite(message.date)) {
      await this.journal.record(message.message_id, message.date * 1000);
    }
  }

  private async setOwnerCommands(): Promise<void> {
    await this.bot.api.setMyCommands([
      { command: 'start', description: 'Меню' },
      { command: 'settings', description: 'Настройки уведомлений' },
      { command: 'stats', description: 'Статистика событий' },
      { command: 'clean', description: 'Очистить чат' },
    ], { scope: { type: 'chat', chat_id: this.config.ownerId } });
  }

  private async clearChat(): Promise<void> {
    const messages = await this.journal.snapshot();
    for (let index = 0; index < messages.length; index += 100) {
      await this.deleteBatch(messages.slice(index, index + 100));
    }
  }

  private async deleteBatch(messages: TrackedMessage[]): Promise<void> {
    if (messages.length === 0) return;
    const ids = messages.map(({ messageId }) => messageId);
    try {
      await this.bot.api.deleteMessages(this.config.ownerId, ids);
      await this.journal.forget(ids);
    } catch (error) {
      this.logger.warn(`Telegram batch deletion failed: ${error instanceof Error ? error.message : String(error)}`);
      for (const id of ids) {
        try {
          await this.bot.api.deleteMessage(this.config.ownerId, id);
          await this.journal.forget([id]);
        } catch (singleError) {
          if (singleError instanceof GrammyError && singleError.error_code === 400) {
            await this.journal.forget([id]);
          } else {
            this.logger.warn(`Telegram message deletion failed: ${singleError instanceof Error ? singleError.message : String(singleError)}`);
          }
        }
      }
    }
  }
}
