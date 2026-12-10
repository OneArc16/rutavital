const pesos = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 });

/** Colombian pesos without cents: "$ 4.700". */
export const enPesos = (valor: number) => pesos.format(valor);

const fechaHoraBogota = new Intl.DateTimeFormat('es-CO', { timeZone: 'America/Bogota', dateStyle: 'medium', timeStyle: 'short' });

/** A stored instant shown in Bogotá time, whatever the browser's zone. */
export const fechaHora = (iso: string) => fechaHoraBogota.format(new Date(iso));

const reloj = new Intl.DateTimeFormat('es-CO', { timeZone: 'America/Bogota', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/** "08:00": the Bogotá time of a stored instant. */
export const horaBogota = (iso: string) => reloj.format(new Date(iso));
