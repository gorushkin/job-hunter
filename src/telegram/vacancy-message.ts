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
  const heading = event.type === 'vacancy.discovered' ? '🟥 NEW' : '🟩 UPD';
  const format = workFormat(event.workFormats);
  const place = (format === 'Гибрид' || format === 'Офис') && event.location?.trim()
    ? ` · ${escape(event.location.trim())}` : '';
  const formatLabel = format ? ` · ${format === 'Удалённая' ? '🟥 ' : ''}${format}` : '';
  const lines = [`<p><b>${heading}${formatLabel}${place}</b></p>`];
  const title = escape(event.title || 'Без названия');
  const url = hhUrl(event.externalUrl);
  lines.push(`<h4>${url ? `<a href="${escape(url)}">${title}</a>` : title}</h4>`);
  const details: string[] = [];
  if (event.employerName?.trim()) details.push(escape(event.employerName.trim()));
  if (event.sourceCreatedAt) details.push(`Создана: ${date(event.sourceCreatedAt)}`);
  if (event.lastChangedAt) details.push(`Изменена: ${date(event.lastChangedAt)}`);
  if (details.length) lines.push(`<p>${details.join('<br/>')}</p>`);
  return lines.join('\n');
}
