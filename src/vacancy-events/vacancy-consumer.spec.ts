import { describe, expect, it, vi } from 'vitest';
import { logAndAck, readNatsUrl } from './vacancy-consumer.service.js';
import { parseVacancyEvent } from './vacancy-event.js';

const event = {
  eventId: '2c0e2a0e-6f8a-4ed3-9d6e-6a4c7f1d0b2a',
  type: 'vacancy.discovered',
  schemaVersion: 1,
  occurredAt: '2026-12-21T18:00:00.000Z',
  vacancy: { id: '0f6a1e4a-8c5f-4ef1-9f0e-0d1e7a2b3c4d', title: 'Developer' },
};

describe('vacancy event handling', () => {
  it('accepts both event types and checks the used fields', () => {
    expect(parseVacancyEvent(event).vacancyId).toBe(event.vacancy.id);
    expect(parseVacancyEvent({ ...event, type: 'vacancy.updated' }).type).toBe('vacancy.updated');
    expect(() => parseVacancyEvent({ ...event, schemaVersion: 2 })).toThrow('Unsupported schemaVersion');
    expect(() => parseVacancyEvent({ ...event, vacancy: {} })).toThrow('Invalid vacancy.id');
  });

  it('logs before acknowledging and omits the vacancy snapshot', () => {
    const calls: string[] = [];
    const message = {
      json: () => event,
      subject: event.type,
      ack: () => { calls.push('ack'); },
    };
    const logger = {
      log: (value: string) => { calls.push('log'); expect(value).toContain(event.eventId); expect(value).not.toContain('Developer'); },
      error: vi.fn(),
    };
    logAndAck(message, logger);
    expect(calls).toEqual(['log', 'ack']);
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('does not acknowledge malformed messages', () => {
    const ack = vi.fn();
    const error = vi.fn();
    logAndAck({ json: () => ({ ...event, schemaVersion: 2 }), subject: event.type, ack }, { log: vi.fn(), error });
    expect(ack).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledWith(expect.stringContaining('Unsupported schemaVersion'));
  });

  it('rejects missing or invalid NATS URLs', () => {
    expect(() => readNatsUrl(undefined)).toThrow('NATS_URL is required');
    expect(() => readNatsUrl('http://localhost:4222')).toThrow('NATS_URL must be');
    expect(readNatsUrl('nats://localhost:4222')).toBe('nats://localhost:4222');
  });
});
