import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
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

  /** Step 4: starts background processing; existing patients are skipped or have their contact updated. */
  async confirmar(id: string, duplicados: 'omitir' | 'actualizar', actor: Actor, encolar: (loteId: string) => Promise<void>) {
    const { count } = await this.prisma.loteImportacion.updateMany({
      where: { id, estado: 'borrador' },
      data: { estado: 'en_proceso', opcionDuplicados: duplicados },
    });
    if (count !== 1) {
      if (!(await this.prisma.loteImportacion.findUnique({ where: { id }, select: { id: true } }))) {
        throw new NotFoundException('Lote no encontrado.');
      }
      throw new ConflictException('El lote ya fue confirmado.');
    }
    await this.audit.record({
      accion: 'importar',
      entidad: 'lote_importacion',
      entidadId: id,
      usuarioId: actor.usuarioId,
      sedeId: actor.sedeId,
      ip: actor.ip,
      userAgent: actor.userAgent,
      detalle: { paso: 'confirmacion', duplicados },
    });
    await encolar(id);
    return this.estado(id);
  }

  async estado(id: string) {
    const lote = await this.prisma.loteImportacion.findUnique({ where: { id } });
    if (!lote) throw new NotFoundException('Lote no encontrado.');
    const { claveObjeto: _c, ...resto } = lote;
    return resto;
  }

  listar() {
    return this.prisma.loteImportacion.findMany({
      where: { tipo: 'pacientes' },
      orderBy: { creadoEn: 'desc' },
      take: 50,
      omit: { claveObjeto: true },
    });
  }

  /** Rejected rows as Excel (plan: "un Excel de errores descargable"). */
  async erroresXlsx(id: string): Promise<Buffer> {
    await this.estado(id);
    const errores = await this.prisma.loteError.findMany({ where: { loteId: id }, orderBy: [{ fila: 'asc' }, { id: 'asc' }] });
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Errores');
    ws.addRow(['fila', 'campo', 'mensaje']);
    ws.getRow(1).font = { bold: true };
    for (const e of errores) ws.addRow([e.fila, e.campo, e.mensaje]);
    ws.columns = [{ width: 8 }, { width: 24 }, { width: 80 }];
    return Buffer.from(await wb.xlsx.writeBuffer());
  }

  /**
   * Step 5: reverts a completed batch while none of its patients has an
   * attention. Runs as one database function (the only path that removes patients).
   */
  async revertir(id: string, actor: Actor) {
    let resultado: { eliminados: number; restaurados: number };
    try {
      [resultado] = await this.prisma.$queryRaw<{ eliminados: number; restaurados: number }[]>`
        SELECT eliminados, restaurados FROM revertir_lote_pacientes(${id}::uuid)`;
    } catch (error) {
      const texto = error instanceof Error ? error.message : '';
      if (texto.includes('lote_no_encontrado')) throw new NotFoundException('Lote no encontrado.');
      if (texto.includes('lote_con_atenciones')) throw new ConflictException('No se puede revertir: hay pacientes del lote con atenciones.');
      if (texto.includes('lote_con_citas')) throw new ConflictException('No se puede revertir: hay pacientes del lote con citas.');
      if (texto.includes('lote_no_completado')) throw new ConflictException('Solo se revierte un lote completado o fallido.');
      throw error;
    }
    await this.audit.record({
      accion: 'importar',
      entidad: 'lote_importacion',
      entidadId: id,
      usuarioId: actor.usuarioId,
      sedeId: actor.sedeId,
      ip: actor.ip,
      userAgent: actor.userAgent,
      detalle: { paso: 'reversion', ...resultado },
    });
    return { ...(await this.estado(id)), ...resultado };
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
