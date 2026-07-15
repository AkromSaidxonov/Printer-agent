import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { validate } from '../middleware/validation.middleware';
import { createApiError } from '../middleware/error.middleware';
import { ActivationService } from '../../services/activation.service';
import { ActivationStatus } from '../../types';
import { ACTIVATION_CODE_LENGTH } from '../../config';
import { createChildLogger } from '../../logger/logger';

const log = createChildLogger('ActivationRoutes');

const activateSchema = z.object({
  code: z
    .string()
    .length(ACTIVATION_CODE_LENGTH as number, `Activation code must be ${ACTIVATION_CODE_LENGTH} digits`)
    .regex(/^\d+$/, 'Activation code must contain only digits'),
});

export function createActivationRouter(
  activationService: ActivationService,
  onActivated: () => Promise<void>,
): Router {
  const router = Router();

  /**
   * GET /activation/status
   * Returns whether the agent is activated.
   */
  router.get('/status', (_req: Request, res: Response) => {
    const status = activationService.getStatus();
    res.json({
      success: true,
      status,
      activated: status === ActivationStatus.ACTIVATED,
    });
  });

  /**
   * POST /activate
   * Accepts a 6-digit activation code and activates the agent.
   */
  router.post(
    '/',
    validate(activateSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      const { code } = req.body as z.infer<typeof activateSchema>;

      if (activationService.isActivated()) {
        next(createApiError('Agent is already activated', 409, 'ALREADY_ACTIVATED'));
        return;
      }

      log.info('Activation attempt received via API', { codeLength: code.length });

      try {
        const result = await activationService.activate(code);

        if (result.success) {
          res.json({ success: true, message: result.message });
          log.info('Activation succeeded — connecting socket with new token');
          void onActivated().catch((err: unknown) => {
            log.error('Failed to connect socket after activation', { error: String(err) });
          });
        } else {
          next(createApiError(result.message, 400, 'ACTIVATION_FAILED'));
        }
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
