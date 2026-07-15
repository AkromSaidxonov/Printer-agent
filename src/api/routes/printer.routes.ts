import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { validate } from '../middleware/validation.middleware';
import { createApiError } from '../middleware/error.middleware';
import { PrinterDetectionService } from '../../services/printer-detection.service';
import { PrinterService } from '../../printer/printer.service';
import { createChildLogger } from '../../logger/logger';

const log = createChildLogger('PrinterRoutes');

const testPrintSchema = z.object({
  printerName: z.string().optional(),
});

const rawPrintSchema = z.object({
  id: z.string().optional(),
  data: z.string().min(1, 'data (base64) is required'),
  copies: z.coerce.number().int().min(1).max(10).default(1),
});

const filePrintSchema = z.object({
  id: z.string().optional(),
  url: z.string().url('url must be a valid URL'),
  printerName: z.string().optional(),
  copies: z.coerce.number().int().min(1).max(10).default(1),
});

export function createPrinterRouter(
  printerDetection: PrinterDetectionService,
  printerService: PrinterService,
): Router {
  const router = Router();

  /**
   * GET /printers
   * Lists all installed Windows printers with their status.
   */
  router.get('/', async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const printers = await printerDetection.getPrinters(true);
      res.json({ success: true, data: printers });
    } catch (err) {
      next(err);
    }
  });

  /**
   * GET /printers/default
   * Returns the printer that will be used for jobs by default.
   */
  router.get('/default', async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const printer = await printerDetection.getDefaultPrinter();
      if (!printer) {
        next(createApiError('No printer found', 404, 'NO_PRINTER'));
        return;
      }
      res.json({ success: true, data: printer });
    } catch (err) {
      next(err);
    }
  });

  /**
   * POST /printers/test-print
   * Sends a test receipt to verify the printer chain is working.
   * Body: { printerName?: string }
   */
  router.post(
    '/test-print',
    validate(testPrintSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      const { printerName } = req.body as z.infer<typeof testPrintSchema>;

      log.info('Test print requested via API', { printerName });

      try {
        const result = await printerService.printTestReceipt(printerName);

        if (result.success) {
          res.json({ success: true, message: 'Test receipt printed successfully', data: result });
        } else {
          next(
            createApiError(
              result.errorMessage ?? 'Print failed',
              500,
              result.errorCode ?? 'PRINT_FAILED',
            ),
          );
        }
      } catch (err) {
        next(err);
      }
    },
  );

  /**
   * POST /printers/print-raw
   * Sends raw bytes (TSPL label, ESC/POS, etc.) directly to the hardware printer.
   * Body: { data: string (base64), copies?: number }
   */
  router.post(
    '/print-raw',
    validate(rawPrintSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      const body = req.body as z.infer<typeof rawPrintSchema>;
      const job = { id: body.id ?? `raw-${Date.now()}`, data: body.data, copies: body.copies };
      log.info('Raw print requested via API', { jobId: job.id, copies: job.copies });
      try {
        const result = await printerService.printRaw(job);
        if (result.success) {
          res.json({ success: true, data: result });
        } else {
          next(createApiError(result.errorMessage ?? 'Raw print failed', 500, result.errorCode ?? 'PRINT_FAILED'));
        }
      } catch (err) {
        next(err);
      }
    },
  );

  /**
   * POST /printers/print-file
   * Downloads a file from URL and prints via Windows (PDF, images, etc.).
   * Body: { url: string, printerName?: string, copies?: number }
   */
  router.post(
    '/print-file',
    validate(filePrintSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      const body = req.body as z.infer<typeof filePrintSchema>;
      const job = { id: body.id ?? `file-${Date.now()}`, url: body.url, printerName: body.printerName, copies: body.copies };
      log.info('File print requested via API', { jobId: job.id, url: job.url });
      try {
        const result = await printerService.printFile(job);
        if (result.success) {
          res.json({ success: true, data: result });
        } else {
          next(createApiError(result.errorMessage ?? 'File print failed', 500, result.errorCode ?? 'PRINT_FAILED'));
        }
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
