import { ConstructorAgenda } from './ConstructorAgenda';

/** Citas S10: "Agenda médica" › "Generar agenda": the agenda builder. */
export function GenerarAgendaPage() {
  return (
    <section aria-labelledby="generar-agenda-titulo" className="flex w-full flex-col gap-6">
      {/* The sidebar already says where the user is; the title stays for screen readers. */}
      <h1 id="generar-agenda-titulo" className="sr-only">
        Generar agenda
      </h1>
      <ConstructorAgenda />
    </section>
  );
}
