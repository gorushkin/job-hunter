import { Injectable } from '@nestjs/common';
import type { VacancyEventSummary } from '../vacancy-events/vacancy-event.js';

const DAY = 24 * 60 * 60 * 1000;
export type EventKind = VacancyEventSummary['type'];

@Injectable()
export class EventStats {
  readonly startedAt = Date.now();
  private readonly events = new Map<string, { at: number; type: EventKind }>();

  record(event: Pick<VacancyEventSummary, 'eventId' | 'type'>): void {
    this.prune();
    if (!this.events.has(event.eventId)) this.events.set(event.eventId, { at: Date.now(), type: event.type });
  }

  snapshot(): Array<{ hours: number; discovered: number; updated: number }> {
    this.prune();
    const now = Date.now();
    return [1, 6, 24].map((hours) => {
      let discovered = 0;
      let updated = 0;
      for (const entry of this.events.values()) {
        if (entry.at < now - hours * 60 * 60 * 1000) continue;
        if (entry.type === 'vacancy.discovered') discovered++;
        else updated++;
      }
      return { hours, discovered, updated };
    });
  }

  private prune(): void {
    const cutoff = Date.now() - DAY;
    for (const [id, entry] of this.events) if (entry.at < cutoff) this.events.delete(id);
  }
}
