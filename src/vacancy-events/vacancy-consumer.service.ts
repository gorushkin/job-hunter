import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { connect, type NatsConnection } from '@nats-io/transport-node';
import {
  AckPolicy,
  DeliverPolicy,
  JetStreamApiCodes,
  JetStreamApiError,
  jetstream,
  jetstreamManager,
  type ConsumerMessages,
  type JetStreamManager,
  type JsMsg,
} from '@nats-io/jetstream';
import { parseVacancyEvent } from './vacancy-event.js';
import { TelegramVacancyBot } from '../telegram/telegram-vacancy-bot.service.js';

const STREAM = 'VACANCIES';
const DURABLE = 'job-hunter-vacancies';
const RETRY_DELAY_MS = 1000;

export async function ensureVacancyConsumer(manager: JetStreamManager, stream = STREAM, durable = DURABLE): Promise<boolean> {
  try {
    await manager.consumers.info(stream, durable);
    return false;
  } catch (error) {
    if (!(error instanceof JetStreamApiError) || error.code !== JetStreamApiCodes.ConsumerNotFound) throw error;
  }
  await manager.consumers.add(stream, {
    durable_name: durable,
    filter_subject: 'vacancy.>',
    ack_policy: AckPolicy.Explicit,
    deliver_policy: DeliverPolicy.New,
    max_deliver: 5,
    ack_wait: 30_000_000_000,
  });
  return true;
}

export function readNatsUrl(value: string | undefined): string {
  if (!value) throw new Error('NATS_URL is required');
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error('NATS_URL must be a valid nats:// or tls:// URL');
  }
  if (!['nats:', 'tls:'].includes(url.protocol) || !url.hostname) {
    throw new Error('NATS_URL must be a valid nats:// or tls:// URL');
  }
  return value;
}

export async function logAndAck(
  message: Pick<JsMsg, 'json' | 'subject' | 'ack' | 'time'>,
  logger: Pick<Logger, 'log' | 'error'>,
  handle: (event: ReturnType<typeof parseVacancyEvent>, publishedAt: Date) => Promise<void> = async () => {},
): Promise<void> {
  try {
    const event = parseVacancyEvent(message.json<unknown>());
    if (message.subject !== event.type) throw new Error('Subject does not match event type');
    logger.log(JSON.stringify({
      eventId: event.eventId,
      type: event.type,
      vacancyId: event.vacancyId,
      occurredAt: event.occurredAt,
      subject: message.subject,
    }));
    await handle(event, message.time);
    message.ack();
  } catch (error) {
    logger.error(`Vacancy event rejected: ${error instanceof Error ? error.message : String(error)}`);
  }
}

@Injectable()
export class VacancyConsumerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(VacancyConsumerService.name);
  private readonly natsUrl = readNatsUrl(process.env.NATS_URL);
  private connection: NatsConnection | null = null;
  private messages: ConsumerMessages | null = null;
  private running = false;
  private worker: Promise<void> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private wakeRetry: (() => void) | null = null;

  constructor(private readonly telegram: TelegramVacancyBot) {}

  onModuleInit(): void {
    this.running = true;
    this.worker = this.run();
  }

  async onModuleDestroy(): Promise<void> {
    this.running = false;
    this.wakeRetry?.();
    this.wakeRetry = null;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    await this.messages?.close();
    await this.connection?.close();
    await this.worker;
  }

  private async run(): Promise<void> {
    while (this.running) {
      try {
        await this.consumeOnce();
      } catch (error) {
        if (this.running) this.logger.warn(`Vacancy consumer retrying: ${error instanceof Error ? error.message : String(error)}`);
      } finally {
        this.messages = null;
        const connection = this.connection;
        this.connection = null;
        await connection?.close();
      }
      if (this.running) await this.waitBeforeRetry();
    }
  }

  private async consumeOnce(): Promise<void> {
    const connection = await connect({
      servers: this.natsUrl,
      name: DURABLE,
      timeout: 5000,
      reconnect: true,
      maxReconnectAttempts: -1,
      reconnectTimeWait: RETRY_DELAY_MS,
    });
    this.connection = connection;
    if (!this.running) return;
    const manager = await jetstreamManager(connection);
    if (!this.running) return;
    if (await ensureVacancyConsumer(manager)) {
      this.logger.log(`Created durable consumer ${DURABLE} with DeliverPolicy.New`);
    }
    const consumer = await jetstream(connection).consumers.get(STREAM, DURABLE);
    if (!this.running) return;
    this.logger.log(`Reading ${STREAM} through ${DURABLE}`);
    const messages = await consumer.consume({ max_messages: 1 });
    this.messages = messages;
    for await (const message of messages) {
      if (!this.running) break;
      await logAndAck(message, this.logger, (event, publishedAt) => this.telegram.handle(event, publishedAt));
    }
  }

  private waitBeforeRetry(): Promise<void> {
    return new Promise((resolve) => {
      this.wakeRetry = resolve;
      this.retryTimer = setTimeout(() => {
        this.retryTimer = null;
        this.wakeRetry = null;
        resolve();
      }, RETRY_DELAY_MS);
    });
  }
}
