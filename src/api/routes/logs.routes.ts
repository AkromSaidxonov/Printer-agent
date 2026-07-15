import fs from 'fs';
import path from 'path';
import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { validate } from '../middleware/validation.middleware';
import { createApiError } from '../middleware/error.middleware';
import { LOG_DIR } from '../../config';

const querySchema = z.object({
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'date must be YYYY-MM-DD')
    .optional(),
  level: z.enum(['combined', 'error']).default('combined'),
  lines: z.coerce.number().int().min(1).max(5000).default(200),
});

export function createLogsRouter(): Router {
  const router = Router();

  /**
   * GET /logs
   * Returns the last N lines of the current combined or error log.
   * Query params: date (YYYY-MM-DD), level (combined|error), lines (1-5000)
   */
  router.get(
    '/',
    validate(querySchema, 'query'),
    (req: Request, res: Response, next: NextFunction) => {
      const { date, level, lines } = req.query as unknown as z.infer<typeof querySchema>;

      const today = new Date().toISOString().slice(0, 10);
      const targetDate = date ?? today;
      const filename = `${level}-${targetDate}.log`;
      const filePath = path.join(LOG_DIR, filename);

      if (!fs.existsSync(filePath)) {
        next(createApiError(`Log file not found: ${filename}`, 404, 'LOG_NOT_FOUND'));
        return;
      }

      try {
        const content = fs.readFileSync(filePath, 'utf8');
        const allLines = content.split('\n').filter(Boolean);
        const tail = allLines.slice(-lines);

        res.json({
          success: true,
          data: {
            filename,
            totalLines: allLines.length,
            returnedLines: tail.length,
            lines: tail,
          },
        });
      } catch (err) {
        next(err);
      }
    },
  );

  /**
   * GET /logs/files
   * Lists all available log files sorted by modification time descending.
   */
  router.get('/files', (_req: Request, res: Response, next: NextFunction) => {
    try {
      if (!fs.existsSync(LOG_DIR)) {
        res.json({ success: true, data: [] });
        return;
      }

      const files = fs
        .readdirSync(LOG_DIR)
        .filter((f) => f.endsWith('.log') && !f.endsWith('.gz'))
        .map((f) => {
          const stat = fs.statSync(path.join(LOG_DIR, f));
          return {
            name: f,
            size: stat.size,
            sizeHuman: formatBytes(stat.size),
            modifiedAt: stat.mtime.toISOString(),
          };
        })
        .sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));

      res.json({ success: true, data: files });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
