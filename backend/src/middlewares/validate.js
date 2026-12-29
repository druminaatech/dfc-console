import { ZodError } from 'zod';
import AppError from '../utils/appError.js';

/**
 * Recursively sanitize strings to prevent XSS (no external dep needed).
 */
const sanitize = (obj) => {
  if (typeof obj === 'string') {
    return obj.trim().replace(/[<>]/g, (c) => (c === '<' ? '&lt;' : '&gt;'));
  }
  if (Array.isArray(obj)) return obj.map(sanitize);
  if (obj !== null && typeof obj === 'object') {
    return Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, sanitize(v)]));
  }
  return obj;
};

/**
 * Validate and sanitize request data using a Zod schema.
 * @param {import('zod').ZodSchema} schema
 * @param {'body'|'query'|'params'} target
 */
export const validate = (schema, target = 'body') => {
  return (req, _res, next) => {
    try {
      const sanitized = sanitize(req[target]);
      // Express 5: req.query is a read-only getter, so plain assignment throws
      Object.defineProperty(req, target, { value: schema.parse(sanitized), writable: true, configurable: true, enumerable: true });
      next();
    } catch (err) {
      if (err instanceof ZodError) {
        const errors = err.issues.map((e) => ({ field: e.path.join('.'), message: e.message }));
        return next(new AppError('Validation failed', 400, errors));
      }
      next(err);
    }
  };
};
