import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';

export class AppError extends Error {
  statusCode: number;
  details?: unknown;

  constructor(statusCode: number, message: string, details?: unknown) {
    super(message);
    this.statusCode = statusCode;
    this.details = details;
  }
}

export function mapPgOrSupabaseError(err: unknown): AppError {
  if (err instanceof AppError) return err;
  if (err instanceof ZodError) {
    return new AppError(400, err.errors[0]?.message || 'Validation failed.', err.errors);
  }
  const obj = err as { code?: string; message?: string; details?: string; status?: number } | null;
  const code = String(obj?.code || '');
  const msg = String(obj?.message || 'Internal server error');
  if (code === '23505' || /duplicate key|already exists|already taken/i.test(msg)) {
    return new AppError(409, msg);
  }
  if (code === '23503') {
    return new AppError(400, 'Referenced record not found or still referenced by dependent records.');
  }
  if (code === '23514' || code === '22P02') {
    return new AppError(400, msg);
  }
  if (code === '42501' || /permission denied|insufficient|row-level security/i.test(msg)) {
    return new AppError(403, 'You do not have permission to perform this action.');
  }
  if (code === 'PGRST116') {
    return new AppError(404, 'Record not found.');
  }
  return new AppError(obj?.status && obj.status >= 400 ? obj.status : 500, msg);
}

export function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>
) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  const mapped = mapPgOrSupabaseError(err);
  const body: Record<string, unknown> = {
    error: mapped.message,
  };
  if (mapped.details) body.details = mapped.details;
  res.status(mapped.statusCode).json(body);
}
