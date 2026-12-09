import { BadRequestException, Injectable } from '@nestjs/common';
import ExcelJS from 'exceljs';
import { randomUUID } from 'node:crypto';
import { AuditService } from '../audit/audit.service.js';
import type { RequestMeta } from '../auth/session.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ObjectStoreService } from '../storage/object-store.service.js';
import { COLUMNAS_PACIENTE } from './columnas.js';
import { leerArchivo } from './lector.js';
import { validarFilas, type Catalogos } from './validar-pacientes.js';

export interface Actor extends RequestMeta {
  usuarioId: string;
  sedeId?: string;
}

export const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const ERRORES_EN_RESPUESTA = 200;
const LOTE = 1000;

@Injectable()
export class ImportacionesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly store: ObjectStoreService,
    private readonly audit: AuditService,
  ) {}

  /** Template with the exact columns and an instructions sheet (plan, step 1). */
  async plantilla(): Promise<Buffer> {
    const wb = new ExcelJS.Workbook();
    const datos = wb.addWorksheet('Pacientes');
    datos.addRow(COLUMNAS_PACIENTE.map((c) => c.columna));
    datos.getRow(1).font = { bold: true };
    datos.columns.forEach((col) => (col.width = 20));
    const ayuda = wb.addWorksheet('Instrucciones');
    ayuda.addRow(['Columna', 'Obligatoria', 'Valores / formato']);
    ayuda.getRow(1).font = { bold: true };
    for (const c of COLUMNAS_PACIENTE) ayuda.addRow([c.columna, c.obligatoria ? 'Sí' : 'No', c.ayuda]);
    ayuda.columns = [{ width: 26 }, { width: 12 }, { width: 80 }];
    return Buffer.from(await wb.xlsx.writeBuffer());
  }

  /**
   * Validates the whole file without saving any patient (plan, step 2) and keeps
   * it as a draft batch, so confirming does not require uploading it again.
   */
  async previsualizar(archivo: Express.Multer.File | undefined, actor: Actor) {
    if (!archivo) throw new BadRequestException('Adjunte el archivo.');
    const filas = await leerArchivo(archivo.buffer, archivo.originalname);
    if (filas.length === 0) throw new BadRequestException('El archivo no tiene filas.');

    const { validas, errores } = validarFilas(filas, await this.catalogos());
    const existentes = await this.contarExistentes(validas.map((v) => ({ tipoDoc: v.datos.tipoDoc, numDoc: v.datos.numDoc })));
    const rechazadas = new Set(errores.map((e) => e.fila)).size;

    const id = randomUUID();
    const claveObjeto = `importaciones/pacientes/${id}`;
    await this.store.put(claveObjeto, archivo.buffer, archivo.mimetype || 'application/octet-stream');
    const lote = await this.prisma.$transaction(async (tx) => {
      const l = await tx.loteImportacion.create({
        data: {
          id,
          tipo: 'pacientes',
          archivo: archivo.originalname.slice(0, 200),
          claveObjeto,
          totalFilas: filas.length,
          validas: validas.length,
          existentes,
          rechazadas,
          usuarioId: actor.usuarioId,
          sedeId: actor.sedeId ?? null,
        },
      });
      for (let i = 0; i < errores.length; i += LOTE) {
        await tx.loteError.createMany({ data: errores.slice(i, i + LOTE).map((e) => ({ ...e, loteId: id })) });
      }
      return l;
    });
    await this.audit.record({
      accion: 'importar',
      entidad: 'lote_importacion',
      entidadId: id,
      usuarioId: actor.usuarioId,
      sedeId: actor.sedeId,
      ip: actor.ip,
      userAgent: actor.userAgent,
      detalle: { paso: 'previsualizacion', archivo: lote.archivo, totalFilas: filas.length, rechazadas },
    });
    return {
      id,
      estado: lote.estado,
      archivo: lote.archivo,
      totalFilas: filas.length,
      validas: validas.length,
      nuevas: validas.length - existentes,
      existentes,
      rechazadas,
      errores: errores.slice(0, ERRORES_EN_RESPUESTA),
    };
  }

  async catalogos(): Promise<Catalogos> {
    const [tiposDoc, municipios, eps] = await Promise.all([
      this.prisma.catalogoTipoDocumento.findMany({ where: { activo: true }, select: { codigo: true } }),
      this.prisma.catalogoDivipola.findMany({ where: { activo: true }, select: { codigo: true } }),
      this.prisma.catalogoEps.findMany({ where: { activo: true }, select: { codigo: true } }),
    ]);
    const set = (rows: { codigo: string }[]) => new Set(rows.map((r) => r.codigo));
    return { tiposDoc: set(tiposDoc), municipios: set(municipios), eps: set(eps) };
  }

  /** Patients of the list that already exist (by document type and number). */
  async existentes(docs: { tipoDoc: string; numDoc: string }[]) {
    const encontrados = new Map<string, string>();
    for (let i = 0; i < docs.length; i += LOTE) {
      const filas = await this.prisma.paciente.findMany({
        where: { OR: docs.slice(i, i + LOTE) },
        select: { id: true, tipoDoc: true, numDoc: true },
      });
      for (const p of filas) encontrados.set(`${p.tipoDoc}:${p.numDoc}`, p.id);
    }
    return encontrados;
  }

  private async contarExistentes(docs: { tipoDoc: string; numDoc: string }[]) {
    return docs.length === 0 ? 0 : (await this.existentes(docs)).size;
  }
}
