import { zodResolver } from '@hookform/resolvers/zod';
import { validatePassword } from '@rutavital/shared';
import { Building2, HeartPulse, KeyRound, ShieldCheck } from 'lucide-react';
import QRCode from 'qrcode';
import { useEffect, useState, type ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Alert, Button, Field } from '../components/ui';
import { ApiError } from '../lib/api';
import { useAuth, type SedeAcceso } from './auth';

/** Runs a submit, exposing the API error messages for an Alert. */
function useEnvio() {
  const [error, setError] = useState<string | null>(null);
  const enviar = async (fn: () => Promise<void>) => {
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'No fue posible conectar con el servidor. Intente de nuevo.');
    }
  };
  return { error, enviar };
}

function AuthLayout({ titulo, icono, children }: { titulo: string; icono: ReactNode; children: ReactNode }) {
  return (
    <main className="grid min-h-dvh place-items-center px-4 py-10">
      <div className="w-full max-w-sm">
        <p className="mb-6 flex items-center justify-center gap-2 text-lg font-semibold text-primario">
          <HeartPulse aria-hidden className="size-6" /> RutaVital
        </p>
        <section className="rounded-control border border-borde bg-superficie p-6 shadow-sm" aria-labelledby="titulo">
          <h1 id="titulo" className="mb-5 flex items-center gap-2 text-xl font-semibold">
            {icono}
            {titulo}
          </h1>
          {children}
        </section>
      </div>
    </main>
  );
}

const codigoSchema = z.object({ codigo: z.string().regex(/^\d{6}$/, 'Ingrese los 6 dígitos del código.') });

function CampoCodigo({ registro, error }: { registro: ReturnType<ReturnType<typeof useForm<{ codigo: string }>>['register']>; error?: string }) {
  return (
    <Field
      {...registro}
      label="Código de verificación"
      inputMode="numeric"
      autoComplete="one-time-code"
      maxLength={6}
      ayuda="Los 6 dígitos que muestra su aplicación de autenticación."
      error={error}
    />
  );
}

export function LoginScreen({ aviso }: { aviso?: string }) {
  const { iniciar } = useAuth();
  const { error, enviar } = useEnvio();
  const schema = z.object({ usuario: z.string().trim().min(1, 'Ingrese su usuario.'), password: z.string().min(1, 'Ingrese su contraseña.') });
  const { register, handleSubmit, formState } = useForm({ resolver: zodResolver(schema) });

  return (
    <AuthLayout titulo="Ingresar" icono={<KeyRound aria-hidden className="size-5 text-primario" />}>
      <form className="flex flex-col gap-4" noValidate onSubmit={handleSubmit((d) => enviar(() => iniciar(d.usuario, d.password)))}>
        {aviso && <Alert tono="exito">{aviso}</Alert>}
        {error && <Alert tono="error">{error}</Alert>}
        <Field {...register('usuario')} label="Usuario" autoComplete="username" autoFocus error={formState.errors.usuario?.message} />
        <Field
          {...register('password')}
          label="Contraseña"
          type="password"
          autoComplete="current-password"
          error={formState.errors.password?.message}
        />
        <Button type="submit" cargando={formState.isSubmitting}>
          Ingresar
        </Button>
      </form>
    </AuthLayout>
  );
}

export function Codigo2faScreen() {
  const { verificar2fa } = useAuth();
  const { error, enviar } = useEnvio();
  const { register, handleSubmit, formState } = useForm({ resolver: zodResolver(codigoSchema) });

  return (
    <AuthLayout titulo="Verificación en dos pasos" icono={<ShieldCheck aria-hidden className="size-5 text-primario" />}>
      <form className="flex flex-col gap-4" noValidate onSubmit={handleSubmit((d) => enviar(() => verificar2fa(d.codigo)))}>
        {error && <Alert tono="error">{error}</Alert>}
        <CampoCodigo registro={register('codigo')} error={formState.errors.codigo?.message} />
        <Button type="submit" cargando={formState.isSubmitting}>
          Verificar
        </Button>
      </form>
    </AuthLayout>
  );
}

export function CambiarContrasenaScreen() {
  const { cambiarContrasena, usuarioIngresado } = useAuth();
  const { error, enviar } = useEnvio();
  const schema = z
    .object({ actual: z.string().min(1, 'Ingrese su contraseña actual.'), nueva: z.string(), confirmar: z.string() })
    .superRefine((d, ctx) => {
      // Same policy the API enforces (packages/shared).
      for (const message of validatePassword(d.nueva, { usuario: usuarioIngresado })) {
        ctx.addIssue({ code: 'custom', path: ['nueva'], message });
      }
      if (d.confirmar !== d.nueva) ctx.addIssue({ code: 'custom', path: ['confirmar'], message: 'Las contraseñas no coinciden.' });
    });
  const { register, handleSubmit, formState } = useForm({ resolver: zodResolver(schema) });

  return (
    <AuthLayout titulo="Cambie su contraseña" icono={<KeyRound aria-hidden className="size-5 text-primario" />}>
      <p className="mb-4 text-sm text-texto-suave">Antes de continuar debe reemplazar la contraseña temporal.</p>
      <form className="flex flex-col gap-4" noValidate onSubmit={handleSubmit((d) => enviar(() => cambiarContrasena(d.actual, d.nueva)))}>
        {error && <Alert tono="error">{error}</Alert>}
        <Field {...register('actual')} label="Contraseña actual" type="password" autoComplete="current-password" error={formState.errors.actual?.message} />
        <Field
          {...register('nueva')}
          label="Nueva contraseña"
          type="password"
          autoComplete="new-password"
          ayuda="Mínimo 8 caracteres. Una frase es fácil de recordar y segura (ej.: rio-cauca-azul). No use su usuario ni contraseñas comunes."
          error={formState.errors.nueva?.message}
        />
        <Field
          {...register('confirmar')}
          label="Confirmar nueva contraseña"
          type="password"
          autoComplete="new-password"
          error={formState.errors.confirmar?.message}
        />
        <Button type="submit" cargando={formState.isSubmitting}>
          Cambiar contraseña
        </Button>
      </form>
    </AuthLayout>
  );
}

export function Configurar2faScreen() {
  const { iniciarConfiguracion2fa, confirmar2fa } = useAuth();
  const { error, enviar } = useEnvio();
  const [datos, setDatos] = useState<{ secret: string; qr: string } | null>(null);
  const { register, handleSubmit, formState } = useForm({ resolver: zodResolver(codigoSchema) });

  useEffect(() => {
    let vigente = true;
    void enviar(async () => {
      const { secret, otpauthUri } = await iniciarConfiguracion2fa();
      // Rendered locally: the secret never goes to a third-party QR service.
      const svg = await QRCode.toString(otpauthUri, { type: 'svg', margin: 1 });
      if (vigente) setDatos({ secret, qr: `data:image/svg+xml;utf8,${encodeURIComponent(svg)}` });
    });
    return () => {
      vigente = false;
    };
    // Runs once: each setup call issues a new secret.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <AuthLayout titulo="Active la verificación en dos pasos" icono={<ShieldCheck aria-hidden className="size-5 text-primario" />}>
      <p className="mb-4 text-sm text-texto-suave">
        Su rol la exige. Escanee el código con una aplicación de autenticación (Google Authenticator, Microsoft
        Authenticator u otra) y escriba el código que muestra.
      </p>
      {datos && (
        <div className="mb-4 flex flex-col items-center gap-2">
          <img src={datos.qr} alt="Código QR para la aplicación de autenticación" className="size-48 rounded-control bg-white p-2" />
          <p className="text-xs text-texto-suave">Si no puede escanear, ingrese esta clave:</p>
          <code className="break-all rounded-control bg-primario-tenue px-2 py-1 text-sm text-primario">{datos.secret}</code>
        </div>
      )}
      <form className="flex flex-col gap-4" noValidate onSubmit={handleSubmit((d) => enviar(() => confirmar2fa(d.codigo)))}>
        {error && <Alert tono="error">{error}</Alert>}
        <CampoCodigo registro={register('codigo')} error={formState.errors.codigo?.message} />
        <Button type="submit" cargando={formState.isSubmitting} disabled={!datos}>
          Activar
        </Button>
      </form>
    </AuthLayout>
  );
}

export function ElegirSedeScreen({ sedes }: { sedes: SedeAcceso[] }) {
  const { elegirSede } = useAuth();
  return (
    <AuthLayout titulo="Elija la sede" icono={<Building2 aria-hidden className="size-5 text-primario" />}>
      <ul className="flex flex-col gap-2">
        {sedes.map((s) => (
          <li key={s.sedeId}>
            <Button variant="contorno" className="w-full justify-start" onClick={() => elegirSede(s)}>
              <Building2 aria-hidden className="size-4 text-texto-suave" />
              {s.nombre}
            </Button>
          </li>
        ))}
      </ul>
    </AuthLayout>
  );
}

export function SinSedesScreen() {
  const { salir } = useAuth();
  return (
    <AuthLayout titulo="Sin sedes asignadas" icono={<Building2 aria-hidden className="size-5 text-advertencia" />}>
      <p className="mb-4 text-sm text-texto">Su usuario no tiene sedes asignadas. Comuníquese con el administrador.</p>
      <Button variant="contorno" onClick={() => void salir()}>
        Salir
      </Button>
    </AuthLayout>
  );
}
