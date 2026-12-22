import type { VacancyEventSummary } from '../vacancy-events/vacancy-event.js';

const escape = (value: string): string => value.replace(/[&<>"']/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]!);

const formatLabels: Record<string, string> = {
  REMOTE: 'Удалённо', ON_SITE: 'На месте', HYBRID: 'Гибрид', FIELD_WORK: 'Разъездная работа',
};

function date(value: string): string {
  return new Intl.DateTimeFormat('ru-RU', {
    timeZone: 'Europe/Moscow', day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(new Date(value)) + ' МСК';
}

function hhUrl(value: string): string | null {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && (url.hostname === 'hh.ru' || url.hostname.endsWith('.hh.ru')) ? url.toString() : null;
  } catch { return null; }
}

export function vacancyMessage(event: VacancyEventSummary): string {
  const heading = event.type === 'vacancy.discovered' ? 'Новая вакансия' : 'Обновлена вакансия';
  const formats = event.workFormats?.map((item) => formatLabels[item] ?? item).join(', ');
  const lines = [`<b>${heading}${formats ? ` ${escape(formats)}` : ''}</b>`];
  lines.push(escape(event.title || 'Без названия'));
  if (event.sourceCreatedAt) lines.push(`Создана на hh: ${date(event.sourceCreatedAt)}`);
  if (event.lastChangedAt) lines.push(`Изменена на hh: ${date(event.lastChangedAt)}`);
  const url = hhUrl(event.externalUrl);
  if (url) lines.push(`<a href="${escape(url)}">Открыть на hh</a>`);
  return lines.join('\n');
}
