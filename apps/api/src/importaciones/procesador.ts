import { Injectable, Logger } from '@nestjs/common';
import type { CrearPaciente } from '@rutavital/shared';
import { AuditService } from '../audit/audit.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ObjectStoreService } from '../storage/object-store.service.js';
import { leerArchivo } from './lector.js';
import { validarFilas } from './validar-pacientes.js';
import { ImportacionesService } from './importaciones.service.js';

const BLOQUE = 200;

/** Contact data an import may update on an existing patient (plan: "actualizar datos de contacto"). */
const CONTACTO = ['telefono', 'email', 'direccion'] as const;

@Injectable()
export class ProcesadorImportacion {
  private readonly log = new Logger(ProcesadorImportacion.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly store: ObjectStoreService,
    private readonly importaciones: ImportacionesService,
    private readonly audit: AuditService,
  ) {}

  /**
   * Re-validates the stored file (catalogs or patients may have changed since the
   * preview), creates new patients, and skips or updates existing ones in blocks.
   */
  async procesar(loteId: string): Promise<void> {
    const lote = await this.prisma.loteImportacion.findUniqueOrThrow({ where: { id: loteId } });
    try {
      const filas = await leerArchivo(await this.store.get(lote.claveObjeto), lote.archivo);
      const { validas, errores } = validarFilas(filas, await this.importaciones.catalogos());
      const existentes = await this.importaciones.existentes(validas.map((v) => ({ tipoDoc: v.datos.tipoDoc, numDoc: v.datos.numDoc })));

      const previos = new Set((await this.prisma.loteError.findMany({ where: { loteId }, select: { fila: true, campo: true } })).map((e) => `${e.fila}:${e.campo}`));
      const nuevosErrores = errores.filter((e) => !previos.has(`${e.fila}:${e.campo}`));
      if (nuevosErrores.length > 0) await this.prisma.loteError.createMany({ data: nuevosErrores.map((e) => ({ ...e, loteId })) });

      let creados = 0;
      let actualizados = 0;
      let omitidos = 0;
      for (let i = 0; i < validas.length; i += BLOQUE) {
        const bloque = validas.slice(i, i + BLOQUE);
        await this.prisma.$transaction(async (tx) => {
          for (const { datos } of bloque) {
            const existenteId = existentes.get(`${datos.tipoDoc}:${datos.numDoc}`);
            if (existenteId) {
              if (lote.opcionDuplicados !== 'actualizar') {
                omitidos += 1;
                continue;
              }
              const actual = await tx.paciente.findUniqueOrThrow({ where: { id: existenteId }, select: { telefono: true, email: true, direccion: true } });
              const cambios = Object.fromEntries(CONTACTO.filter((c) => datos[c] !== undefined).map((c) => [c, datos[c]]));
              await tx.paciente.update({ where: { id: existenteId }, data: cambios });
              await tx.loteRegistro.create({ data: { loteId, pacienteId: existenteId, accion: 'actualizado', antes: actual } });
              actualizados += 1;
            } else {
              const id = await this.crear(tx, datos, lote.usuarioId);
              await tx.loteRegistro.create({ data: { loteId, pacienteId: id, accion: 'creado' } });
              creados += 1;
            }
          }
        });
      }

      const rechazadas = new Set(errores.map((e) => e.fila)).size;
      await this.prisma.loteImportacion.update({
        where: { id: loteId },
        data: { estado: 'completado', creados, actualizados, omitidos, rechazadas, procesadoEn: new Date() },
      });
      await this.audit.record({
        accion: 'importar',
        entidad: 'lote_importacion',
        entidadId: loteId,
        usuarioId: lote.usuarioId,
        sedeId: lote.sedeId,
        detalle: { paso: 'procesamiento', creados, actualizados, omitidos, rechazadas },
      });
    } catch (error) {
      this.log.error(`Import ${loteId} failed`, error instanceof Error ? error.stack : String(error));
      await this.prisma.loteImportacion.update({
        where: { id: loteId },
        data: { estado: 'fallido', error: error instanceof Error ? error.message.slice(0, 500) : 'Error desconocido' },
      });
    }
  }

  private async crear(tx: Prisma.TransactionClient, datos: CrearPaciente, usuarioId: string): Promise<string> {
    const { autorizaTratamientoDatos: _a, acompanantes, fechaNacimiento, ...resto } = datos;
    const p = await tx.paciente.create({
      data: {
        ...resto,
        fechaNacimiento: new Date(`${fechaNacimiento}T00:00:00Z`),
        autorizacionDatosEn: new Date(),
        creadoPorId: usuarioId,
        acompanantes: { create: acompanantes },
      },
      select: { id: true },
    });
    return p.id;
  }
}
