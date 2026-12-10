const pesos = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 });

/** Colombian pesos without cents: "$ 4.700". */
export const enPesos = (valor: number) => pesos.format(valor);

const horaBogota = new Intl.DateTimeFormat('es-CO', { timeZone: 'America/Bogota', dateStyle: 'medium', timeStyle: 'short' });

/** A stored instant shown in Bogotá time, whatever the browser's zone. */
export const fechaHora = (iso: string) => horaBogota.format(new Date(iso));
