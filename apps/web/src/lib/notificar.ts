import { toast } from 'sonner';

/**
 * Toast notifications for actions that went well (or need attention). Errors tied to
 * a form stay inline next to it; these confirm what happened without moving the page.
 */
export const notificar = {
  exito: (titulo: string, descripcion?: string) => toast.success(titulo, { description: descripcion }),
  error: (titulo: string, descripcion?: string) => toast.error(titulo, { description: descripcion }),
  aviso: (titulo: string, descripcion?: string) => toast.warning(titulo, { description: descripcion }),
  info: (titulo: string, descripcion?: string) => toast.info(titulo, { description: descripcion }),
};
