import { ClipboardList } from 'lucide-react';
import { Link } from 'react-router';

/** There is no admissions list: an admission starts from the patient, and the day's are in the agenda. */
export function AdmisionesPage() {
  return (
    <section className="max-w-2xl">
      <h1 className="mb-3 flex items-center gap-2 text-xl font-semibold">
        <ClipboardList aria-hidden className="size-5 text-primario" /> Admisiones
      </h1>
      <p className="mb-4 text-texto-suave">
        Para registrar la llegada de un paciente, búsquelo por documento y use «Registrar admisión» en su ficha. Las admisiones del día
        están en la agenda.
      </p>
      <div className="flex flex-wrap gap-3">
        <Link to="/pacientes" className="rounded-control bg-primario px-4 py-2 text-sm font-medium text-primario-contraste">
          Buscar paciente
        </Link>
        <Link to="/agenda" className="rounded-control border border-borde px-4 py-2 text-sm font-medium hover:bg-primario-tenue">
          Ver agenda
        </Link>
      </div>
    </section>
  );
}
