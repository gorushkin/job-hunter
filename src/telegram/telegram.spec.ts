import { mkdtemp, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { ActivationStore } from './activation-store.js';
import { EventStats } from './event-stats.js';
import { MessageJournal } from './message-journal.js';
import { readTelegramConfig, TelegramVacancyBot } from './telegram-vacancy-bot.service.js';
import { vacancyMessage } from './vacancy-message.js';
import type { VacancyEventSummary } from '../vacancy-events/vacancy-event.js';

const event: VacancyEventSummary = {
  eventId: '00000000-0000-4000-8000-000000000001', type: 'vacancy.discovered', schemaVersion: 1,
  occurredAt: '2026-12-21T18:00:00.000Z', vacancyId: 'id', title: '<Developer & Co>',
  employerName: 'Acme', location: 'Москва',
  externalUrl: 'https://hh.ru/vacancy/123', sourceCreatedAt: '2026-12-21T10:00:00Z',
  lastChangedAt: '2026-12-21T11:00:00Z', workFormats: ['REMOTE', 'HYBRID'],
};

describe('Telegram vacancy formatting and statistics', () => {
  it('uses hh dates and escapes the title and link', () => {
    const text = vacancyMessage(event);
    expect(text.split('\n')[0]).toBe('<b>🟥🟥 NEW · Удалённая</b>');
    expect(text.split('\n')[1]).toBe('<b><a href="https://hh.ru/vacancy/123">&lt;Developer &amp; Co&gt;</a></b>');
    expect(text.split('\n')[2]).toBe('Acme');
    expect(text).toContain('Создана: 21.12.2026, 13:00');
    expect(text).toContain('Изменена: 21.12.2026, 14:00');
    expect(text).not.toContain('на hh');
    expect(text).not.toContain('МСК');
    expect(text).not.toContain('Открыть на hh');
    expect(text).not.toContain('18:00');
  });

  it('omits absent data and untrusted links', () => {
    const text = vacancyMessage({ ...event, title: null, employerName: null, location: null, externalUrl: 'https://evil.test/vacancy', sourceCreatedAt: null, lastChangedAt: null, workFormats: null });
    expect(text.split('\n')[0]).toBe('<b>🟥🟩 NEW · Формат не указан</b>');
    expect(text.split('\n')[1]).toBe('<b>Без названия</b>');
    expect(text.split('\n')).toHaveLength(2);
    expect(text).not.toContain('Создана');
    expect(text).not.toContain('href=');
  });

  it('places an updated vacancy format on the first line', () => {
    const text = vacancyMessage({ ...event, type: 'vacancy.updated', workFormats: ['HYBRID'] });
    expect(text.split('\n')[0]).toBe('<b>🟩🟩 UPDATED · Гибрид · Москва</b>');
    expect(text.split('\n')[1]).toBe('<b><a href="https://hh.ru/vacancy/123">&lt;Developer &amp; Co&gt;</a></b>');
    expect(text).not.toContain('Формат:');
  });

  it('escapes the employer and location and omits location for remote work', () => {
    const fields = { employerName: '<Acme & Co>', location: '<Москва & область>' };
    const hybrid = vacancyMessage({ ...event, ...fields, workFormats: ['HYBRID'] });
    expect(hybrid.split('\n')[0]).toBe('<b>🟥🟩 NEW · Гибрид · &lt;Москва &amp; область&gt;</b>');
    expect(hybrid.split('\n')[2]).toBe('&lt;Acme &amp; Co&gt;');
    expect(vacancyMessage({ ...event, ...fields, workFormats: ['ON_SITE'] }).split('\n')[0]).toContain('Офис · &lt;Москва &amp; область&gt;');
    expect(vacancyMessage({ ...event, ...fields, workFormats: ['REMOTE'] }).split('\n')[0]).not.toContain('Москва');
  });

  it.each([
    [['ON_SITE', 'FIELD_WORK', 'HYBRID', 'REMOTE'], 'Удалённая'],
    [['FIELD_WORK', 'ON_SITE', 'HYBRID'], 'Гибрид'],
    [['FIELD_WORK', 'ON_SITE'], 'Офис'],
    [['FIELD_WORK'], 'Другое'],
    [['UNKNOWN'], 'Другое'],
  ])('selects the highest priority format from %j', (workFormats, format) => {
    expect(vacancyMessage({ ...event, workFormats, location: null }).split('\n')[0]).toBe(`<b>🟥${format === 'Удалённая' ? '🟥' : '🟩'} NEW · ${format}</b>`);
  });

  it.each([
    ['vacancy.discovered', ['REMOTE'], '<b>🟥🟥 NEW · Удалённая</b>'],
    ['vacancy.discovered', ['ON_SITE'], '<b>🟥🟩 NEW · Офис · Москва</b>'],
    ['vacancy.updated', ['REMOTE'], '<b>🟩🟥 UPDATED · Удалённая</b>'],
    ['vacancy.updated', ['ON_SITE'], '<b>🟩🟩 UPDATED · Офис · Москва</b>'],
  ] as const)('scores novelty and work format separately for %s and %j', (type, workFormats, heading) => {
    expect(vacancyMessage({ ...event, type, workFormats: [...workFormats] }).split('\n')[0]).toBe(heading);
  });

  it.each([null, []])('shows location for missing non-remote formats (%j)', (workFormats) => {
    expect(vacancyMessage({ ...event, workFormats }).split('\n')[0]).toBe('<b>🟥🟩 NEW · Формат не указан · Москва</b>');
  });

  it('shows location for an unknown non-remote format', () => {
    expect(vacancyMessage({ ...event, workFormats: ['UNKNOWN'] }).split('\n')[0]).toBe('<b>🟥🟩 NEW · Другое · Москва</b>');
  });

  it('counts event IDs in sliding windows and forgets old entries', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(0);
      const stats = new EventStats();
      stats.record(event);
      stats.record(event);
      vi.setSystemTime(2 * 60 * 60 * 1000);
      stats.record({ ...event, eventId: '2', type: 'vacancy.updated' });
      expect(stats.snapshot()).toEqual([
        { hours: 1, discovered: 0, updated: 1 },
        { hours: 6, discovered: 1, updated: 1 },
        { hours: 24, discovered: 1, updated: 1 },
      ]);
      vi.setSystemTime(25 * 60 * 60 * 1000);
      expect(stats.snapshot()[2]).toEqual({ hours: 24, discovered: 0, updated: 1 });
    } finally { vi.useRealTimers(); }
  });
});

describe('Telegram activation and access', () => {
  it('persists only the owner chat and ignores it for a new owner', async () => {
    const path = join(await mkdtemp(join(tmpdir(), 'job-hunter-activation-')), 'activation.json');
    const store = new ActivationStore(path);
    expect(await store.load(1)).toBeNull();
    await store.save(1, 1);
    expect(await store.load(1)).toMatchObject({ chatId: 1, activatedAt: expect.any(Number) });
    expect(await store.load(2)).toBeNull();
    await expect(store.save(1, 2)).rejects.toThrow();
  });

  it('uses the file timestamp for activation files written by the previous version', async () => {
    const path = join(await mkdtemp(join(tmpdir(), 'job-hunter-legacy-')), 'activation.json');
    await writeFile(path, JSON.stringify({ ownerId: 1, chatId: 1 }));
    const activation = await new ActivationStore(path).load(1);
    expect(activation?.chatId).toBe(1);
    expect(activation?.activatedAt).toBeCloseTo((await stat(path)).mtimeMs, 0);
  });

  it('validates required configuration', () => {
    expect(() => readTelegramConfig({})).toThrow('TELEGRAM_BOT_TOKEN');
    expect(() => readTelegramConfig({ TELEGRAM_BOT_TOKEN: '123:abc', ADMIN_USER_ID: 'x' })).toThrow('ADMIN_USER_ID');
    expect(readTelegramConfig({ TELEGRAM_BOT_TOKEN: '123:abc', ADMIN_USER_ID: '1' }).ownerId).toBe(1);
  });

  it('gates delivery with start and independent switches and counts before start', async () => {
    const previous = { token: process.env.TELEGRAM_BOT_TOKEN, id: process.env.ADMIN_USER_ID, dir: process.env.DATA_DIR };
    process.env.TELEGRAM_BOT_TOKEN = '123:abc';
    process.env.ADMIN_USER_ID = '1';
    process.env.DATA_DIR = await mkdtemp(join(tmpdir(), 'job-hunter-bot-'));
    try {
      const stats = new EventStats();
      const service = new TelegramVacancyBot(stats);
      const calls: Array<{ method: string; payload: Record<string, unknown> }> = [];
      service.bot.api.config.use(async (_prev, method, payload) => {
        calls.push({ method, payload: payload as Record<string, unknown> });
        return { ok: true, result: method === 'getMe'
          ? { id: 123, is_bot: true, first_name: 'Bot', username: 'test_bot', can_join_groups: false, can_read_all_group_messages: false, supports_inline_queries: false }
          : true } as never;
      });
      await service.bot.init();
      await service.handle(event, new Date());
      expect(stats.snapshot()[0]?.discovered).toBe(1);
      expect(calls.some((call) => call.method === 'sendMessage')).toBe(false);
      const message = (id: number, text: string) => ({ update_id: Date.now(), message: {
        message_id: 1, date: 1, chat: { id, type: 'private' as const, first_name: 'User' },
        from: { id, is_bot: false, first_name: 'User' }, text,
        entities: [{ type: 'bot_command' as const, offset: 0, length: text.length }],
      } });
      await service.bot.handleUpdate(message(2, '/start'));
      expect(calls.some((call) => call.method === 'sendMessage' && call.payload.chat_id === 2)).toBe(true);
      calls.length = 0;
      await service.bot.handleUpdate({ update_id: 3, callback_query: { id: 'foreign', from: { id: 2, is_bot: false, first_name: 'Other' }, chat_instance: 'x', data: 'toggle:discovered', message: message(2, '').message } });
      expect(calls.map((call) => call.method)).toEqual(['answerCallbackQuery']);
      calls.length = 0;
      await service.bot.handleUpdate(message(1, '/start'));
      const activation = await new ActivationStore(join(process.env.DATA_DIR, 'activation.json')).load(1);
      await service.bot.handleUpdate(message(1, '/start'));
      expect(calls.find((call) => call.method === 'setMyCommands')?.payload.commands).toContainEqual({ command: 'clean', description: 'Очистить чат' });
      expect(await new ActivationStore(join(process.env.DATA_DIR, 'activation.json')).load(1)).toEqual(activation);
      calls.length = 0;
      await service.handle({ ...event, eventId: 'queued-before-start' }, new Date(Date.now() - 60_000));
      expect(calls.some((call) => call.method === 'sendMessage')).toBe(false);
      calls.length = 0;
      await service.handle({ ...event, eventId: '2' }, new Date(Date.now() + 1_000));
      expect(calls.filter((call) => call.method === 'sendMessage')).toHaveLength(1);
      expect(calls.find((call) => call.method === 'sendMessage')?.payload).toMatchObject({
        parse_mode: 'HTML', link_preview_options: { is_disabled: true },
        text: expect.stringContaining('<b>🟥🟥 NEW · Удалённая</b>\n<b><a href="https://hh.ru/vacancy/123">&lt;Developer &amp; Co&gt;</a></b>'),
      });
      calls.length = 0;
      await service.bot.handleUpdate({ update_id: 4, callback_query: { id: 'cb', from: { id: 1, is_bot: false, first_name: 'User' }, chat_instance: 'x', data: 'toggle:updated', message: message(1, '').message } });
      await service.handle({ ...event, eventId: '3', type: 'vacancy.updated' }, new Date(Date.now() + 1_000));
      expect(calls.some((call) => call.method === 'sendMessage')).toBe(false);
      expect(stats.snapshot()[0]?.updated).toBe(1);
      expect(await new ActivationStore(join(process.env.DATA_DIR, 'activation.json')).load(1)).toMatchObject({ chatId: 1, activatedAt: expect.any(Number) });
      const restarted = new TelegramVacancyBot(new EventStats());
      vi.spyOn(restarted.bot, 'start').mockResolvedValue();
      vi.spyOn(restarted.bot.api, 'setMyCommands').mockResolvedValue(true);
      await restarted.onModuleInit();
      expect(restarted.bot.api.setMyCommands).toHaveBeenCalledWith(expect.arrayContaining([{ command: 'clean', description: 'Очистить чат' }]), { scope: { type: 'chat', chat_id: 1 } });
      const send = vi.spyOn(restarted.bot.api, 'sendMessage').mockResolvedValue({} as never);
      await restarted.handle({ ...event, eventId: 'old-after-restart' }, new Date(Date.now() - 60_000));
      expect(send).not.toHaveBeenCalled();
      await restarted.handle({ ...event, eventId: '4', type: 'vacancy.updated' }, new Date(Date.now() + 1_000));
      expect(send).toHaveBeenCalledOnce();
      send.mockRejectedValueOnce(new Error('network'));
      await expect(restarted.handle({ ...event, eventId: '5' }, new Date(Date.now() + 1_000))).rejects.toThrow('Telegram delivery failed');
    } finally {
      if (previous.token === undefined) delete process.env.TELEGRAM_BOT_TOKEN; else process.env.TELEGRAM_BOT_TOKEN = previous.token;
      if (previous.id === undefined) delete process.env.ADMIN_USER_ID; else process.env.ADMIN_USER_ID = previous.id;
      if (previous.dir === undefined) delete process.env.DATA_DIR; else process.env.DATA_DIR = previous.dir;
    }
  });
});

describe('Telegram chat clearing', () => {
  it('deletes tracked chat messages after restart without resetting delivery or statistics', async () => {
    const previous = { token: process.env.TELEGRAM_BOT_TOKEN, id: process.env.ADMIN_USER_ID, dir: process.env.DATA_DIR };
    process.env.TELEGRAM_BOT_TOKEN = '123:abc';
    process.env.ADMIN_USER_ID = '1';
    process.env.DATA_DIR = await mkdtemp(join(tmpdir(), 'job-hunter-clear-'));
    try {
      let nextMessageId = 100;
      const calls: Array<{ method: string; payload: Record<string, unknown> }> = [];
      const setup = async (service: TelegramVacancyBot) => {
        service.bot.api.config.use(async (_prev, method, payload) => {
          calls.push({ method, payload: payload as Record<string, unknown> });
          const result = method === 'getMe'
            ? { id: 123, is_bot: true, first_name: 'Bot', username: 'test_bot', can_join_groups: false, can_read_all_group_messages: false, supports_inline_queries: false }
            : method === 'sendMessage'
              ? { message_id: nextMessageId++, date: Math.floor(Date.now() / 1000), chat: { id: 1, type: 'private' } }
              : true;
          return { ok: true, result } as never;
        });
        await service.bot.init();
      };
      const message = (id: number, messageId: number, text: string) => ({ update_id: messageId, message: {
        message_id: messageId, date: Math.floor(Date.now() / 1000),
        chat: { id, type: 'private' as const, first_name: 'User' },
        from: { id, is_bot: false, first_name: 'User' }, text,
        entities: [{ type: 'bot_command' as const, offset: 0, length: text.length }],
      } });
      const callback = (userId: number, data: string, messageId = 100) => ({
        update_id: nextMessageId++, callback_query: {
          id: `cb-${nextMessageId}`, from: { id: userId, is_bot: false, first_name: 'User' },
          chat_instance: 'x', data,
          message: { ...message(1, messageId, '').message, from: { id: 123, is_bot: true, first_name: 'Bot' } },
        },
      });
      const stats = new EventStats();
      const service = new TelegramVacancyBot(stats);
      await setup(service);
      await service.bot.handleUpdate(message(2, 20, '/start'));
      await service.bot.handleUpdate(message(1, 10, '/start'));
      const menu = calls.find((call) => call.method === 'sendMessage' && call.payload.chat_id === 1);
      expect(JSON.stringify(menu?.payload.reply_markup)).not.toContain('Очистить чат');
      expect(calls.find((call) => call.method === 'setMyCommands')?.payload.commands).toContainEqual({ command: 'clean', description: 'Очистить чат' });
      await service.bot.handleUpdate(message(1, 11, '/stats'));
      await service.handle({ ...event, eventId: 'clear-event' }, new Date(Date.now() + 1000));
      expect(stats.snapshot()[0]?.discovered).toBe(1);
      calls.length = 0;
      await service.bot.handleUpdate(message(2, 20, '/clean'));
      expect(calls.map((call) => call.method)).toEqual(['sendMessage']);

      const restarted = new TelegramVacancyBot(stats);
      await setup(restarted);
      vi.spyOn(restarted.bot, 'start').mockResolvedValue();
      await restarted.onModuleInit();
      expect(calls.findLast((call) => call.method === 'setMyCommands')?.payload.commands).toContainEqual({ command: 'clean', description: 'Очистить чат' });
      await restarted.bot.handleUpdate(callback(1, 'toggle:updated'));
      calls.length = 0;
      await restarted.bot.handleUpdate(message(1, 12, '/clean'));
      expect(calls.filter((call) => call.method === 'sendMessage')).toHaveLength(0);
      const deleted = calls.filter((call) => call.method === 'deleteMessages')
        .flatMap((call) => call.payload.message_ids as number[]);
      expect(deleted).toEqual(expect.arrayContaining([10, 11, 12, 100, 101, 102]));
      expect(deleted).not.toContain(20);
      expect(stats.snapshot()[0]?.discovered).toBe(1);
      calls.length = 0;
      await restarted.handle({ ...event, eventId: 'updated-after-clear', type: 'vacancy.updated' }, new Date(Date.now() + 1000));
      expect(calls.some((call) => call.method === 'sendMessage')).toBe(false);
      expect(stats.snapshot()[0]?.updated).toBe(1);
      await restarted.handle({ ...event, eventId: 'after-clear' }, new Date(Date.now() + 1000));
      expect(calls.some((call) => call.method === 'sendMessage')).toBe(true);
      await restarted.bot.handleUpdate(message(1, 13, '/start'));
      expect(calls.some((call) => call.method === 'sendMessage' && JSON.stringify(call.payload.reply_markup)?.includes('Настройки'))).toBe(true);
    } finally {
      if (previous.token === undefined) delete process.env.TELEGRAM_BOT_TOKEN; else process.env.TELEGRAM_BOT_TOKEN = previous.token;
      if (previous.id === undefined) delete process.env.ADMIN_USER_ID; else process.env.ADMIN_USER_ID = previous.id;
      if (previous.dir === undefined) delete process.env.DATA_DIR; else process.env.DATA_DIR = previous.dir;
    }
  });

  it('continues past failed deletions and retains transient failures for retry', async () => {
    const previous = { token: process.env.TELEGRAM_BOT_TOKEN, id: process.env.ADMIN_USER_ID, dir: process.env.DATA_DIR };
    process.env.TELEGRAM_BOT_TOKEN = '123:abc';
    process.env.ADMIN_USER_ID = '1';
    process.env.DATA_DIR = await mkdtemp(join(tmpdir(), 'job-hunter-clear-errors-'));
    try {
      const journal = new MessageJournal(join(process.env.DATA_DIR, 'messages.json'), 1);
      await Promise.all([1, 2, 3].map((id) => journal.record(id, Date.now())));
      const service = new TelegramVacancyBot(new EventStats());
      const attempted: number[] = [];
      service.bot.api.config.use(async (_prev, method, payload) => {
        if (method === 'getMe') return { ok: true, result: { id: 123, is_bot: true, first_name: 'Bot', username: 'test_bot', can_join_groups: false, can_read_all_group_messages: false, supports_inline_queries: false } } as never;
        if (method === 'deleteMessages') throw new Error('batch failed');
        if (method === 'deleteMessage') {
          const id = (payload as { message_id: number }).message_id;
          attempted.push(id);
          if (id === 2) throw new Error('temporary failure');
          if (id === 3) return { ok: false, error_code: 400, description: 'Bad Request: message cannot be deleted' } as never;
        }
        return { ok: true, result: true } as never;
      });
      await service.bot.init();
      await service.bot.handleUpdate({ update_id: 50, message: {
        message_id: 4, date: Math.floor(Date.now() / 1000), chat: { id: 1, type: 'private', first_name: 'User' },
        from: { id: 1, is_bot: false, first_name: 'User' }, text: '/clean',
        entities: [{ type: 'bot_command', offset: 0, length: 6 }],
      } });
      expect(attempted).toEqual([1, 2, 3, 4]);
      expect((await new MessageJournal(join(process.env.DATA_DIR, 'messages.json'), 1).snapshot()).map(({ messageId }) => messageId)).toEqual([2]);
    } finally {
      if (previous.token === undefined) delete process.env.TELEGRAM_BOT_TOKEN; else process.env.TELEGRAM_BOT_TOKEN = previous.token;
      if (previous.id === undefined) delete process.env.ADMIN_USER_ID; else process.env.ADMIN_USER_ID = previous.id;
      if (previous.dir === undefined) delete process.env.DATA_DIR; else process.env.DATA_DIR = previous.dir;
    }
  });
});
