import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Queue, Worker } from 'bullmq';
import { Redis } from 'ioredis';
import { ProcesadorImportacion } from './procesador.js';

const COLA = 'importaciones';
const PREFIJO = 'rv:bull';

function conexion() {
  const url = process.env.REDIS_URL;
  if (!url) throw new Error('REDIS_URL is not set');
  // BullMQ workers need blocking commands without a retry limit.
  return new Redis(url, { maxRetriesPerRequest: null });
}

/**
 * Background processing of confirmed imports (plan: BullMQ + Redis, so large
 * files do not block the server). The worker runs inside the API process.
 */
@Injectable()
export class ColaImportaciones implements OnModuleInit, OnModuleDestroy {
  private queue?: Queue;
  private worker?: Worker;
  private conexiones: Redis[] = [];

  constructor(private readonly procesador: ProcesadorImportacion) {}

  onModuleInit(): void {
    const [cola, trabajador] = [conexion(), conexion()];
    this.conexiones = [cola, trabajador];
    this.queue = new Queue(COLA, { connection: cola, prefix: PREFIJO });
    this.worker = new Worker(COLA, (job) => this.procesador.procesar(job.data.loteId as string), {
      connection: trabajador,
      prefix: PREFIJO,
      concurrency: 1,
    });
  }

  async encolar(loteId: string): Promise<void> {
    await this.queue!.add('pacientes', { loteId }, { jobId: loteId, removeOnComplete: 100, removeOnFail: 100, attempts: 1 });
  }

  async onModuleDestroy(): Promise<void> {
    await this.worker?.close();
    await this.queue?.close();
    await Promise.all(this.conexiones.map((c) => c.quit()));
  }
}
