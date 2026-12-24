import type { VacancyEventSummary } from '../vacancy-events/vacancy-event.js';

const escape = (value: string): string => value.replace(/[&<>"']/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]!);

function workFormat(formats: string[] | null): string | null {
  if (!formats?.length) return null;
  if (formats.includes('REMOTE')) return 'Удалённая';
  if (formats.includes('HYBRID')) return 'Гибрид';
  if (formats.includes('ON_SITE')) return 'Офис';
  return 'Другое';
}

function date(value: string): string {
  return new Intl.DateTimeFormat('ru-RU', {
    timeZone: 'Europe/Moscow', day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(new Date(value));
}

function hhUrl(value: string): string | null {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && (url.hostname === 'hh.ru' || url.hostname.endsWith('.hh.ru')) ? url.toString() : null;
  } catch { return null; }
}

export function vacancyMessage(event: VacancyEventSummary): string {
  const novelty = event.type === 'vacancy.discovered' ? '🟩' : '🟥';
  const heading = event.type === 'vacancy.discovered' ? 'NEW' : 'UPDATED';
  const format = workFormat(event.workFormats);
  const fit = format === 'Удалённая' ? '🟩' : '🟥';
  const place = (format === 'Гибрид' || format === 'Офис') && event.location?.trim()
    ? ` · ${escape(event.location.trim())}` : '';
  const lines = [`<b>${novelty}${fit} ${heading} · ${format ?? 'Формат не указан'}${place}</b>`];
  const title = escape(event.title || 'Без названия');
  const url = hhUrl(event.externalUrl);
  lines.push(`<b>${url ? `<a href="${escape(url)}">${title}</a>` : title}</b>`);
  if (event.employerName?.trim()) lines.push(escape(event.employerName.trim()));
  if (event.sourceCreatedAt) lines.push(`Создана: ${date(event.sourceCreatedAt)}`);
  if (event.lastChangedAt) lines.push(`Изменена: ${date(event.lastChangedAt)}`);
  return lines.join('\n');
}
