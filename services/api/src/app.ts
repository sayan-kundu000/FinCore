import express, { type Express } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import type { DbClient } from './db/types.js';
import type { AppConfig } from './config/env.js';
import { requestContextMiddleware } from './middleware/requestContext.js';
import { errorHandler } from './middleware/errorHandler.js';
import { createAuthMiddleware } from './middleware/auth.js';
import { LedgerService } from './modules/ledger/ledger.service.js';
import { AuditService } from './modules/audit/audit.service.js';
import { NotificationService } from './modules/notifications/notifications.service.js';
import { AuthService } from './modules/auth/auth.service.js';
import { TransfersService } from './modules/transfers/transfers.service.js';
import { PaymentsService } from './modules/payments/payments.service.js';
import { JobQueueService } from './jobs/queue.js';
import { createAuthRouter } from './modules/auth/auth.routes.js';
import { createAccountsRouter } from './modules/accounts/accounts.routes.js';
import { createBeneficiariesRouter } from './modules/beneficiaries/beneficiaries.routes.js';
import { createTransfersRouter } from './modules/transfers/transfers.routes.js';
import { createPaymentsRouter } from './modules/payments/payments.routes.js';
import { createDisputesRouter } from './modules/disputes/disputes.routes.js';
import { createReconciliationRouter } from './modules/reconciliation/reconciliation.routes.js';
import { createStatementsRouter } from './modules/statements/statements.routes.js';
import { createRiskRouter } from './modules/risk/risk.routes.js';
import { createOpsRouter } from './modules/ops/ops.routes.js';
import { createHealthRouter } from './modules/health/health.routes.js';

export interface AppBundle {
  app: Express;
  ledger: LedgerService;
  transfers: TransfersService;
  payments: PaymentsService;
  jobs: JobQueueService;
}

export function createApp(db: DbClient, cfg: AppConfig): AppBundle {
  const app = express();
  app.use(helmet());
  app.use(
    cors({
      origin: cfg.CORS_ORIGIN.split(',').map((s) => s.trim()),
      credentials: true,
    })
  );
  app.use(
    express.json({
      limit: '1mb',
      verify: (req, _res, buf) => {
        (req as express.Request).rawBody = buf.toString('utf8');
      },
    })
  );
  app.use(requestContextMiddleware);

  const ledger = new LedgerService(db);
  const audit = new AuditService(db);
  const notifications = new NotificationService(db);
  const authService = new AuthService(db, cfg, ledger, audit, notifications);
  const transfers = new TransfersService(db, cfg, ledger, audit, notifications);
  const payments = new PaymentsService(db, cfg, ledger, audit, notifications);
  const jobs = new JobQueueService(db, cfg);

  const { authenticate, requireRole, requireRecentReauth } = createAuthMiddleware(db, cfg);

  app.use('/', createHealthRouter(db, cfg));

  const apiV1 = express.Router();
  apiV1.use('/auth', createAuthRouter(authService, db, authenticate));
  apiV1.use('/', createAccountsRouter(db, ledger, audit, authenticate, requireRole, requireRecentReauth));
  apiV1.use('/beneficiaries', createBeneficiariesRouter(db, audit, authenticate));
  apiV1.use('/transfers', createTransfersRouter(db, transfers, authenticate, requireRole, requireRecentReauth));
  apiV1.use('/', createPaymentsRouter(db, payments, authenticate, requireRole));
  apiV1.use('/', createDisputesRouter(db, transfers, audit, notifications, authenticate, requireRole, requireRecentReauth));
  apiV1.use('/reconciliation', createReconciliationRouter(db, audit, authenticate, requireRole));
  apiV1.use('/statements', createStatementsRouter(db, cfg, authenticate));
  apiV1.use('/risk', createRiskRouter(db, cfg, audit, authenticate, requireRole));
  apiV1.use('/ops', createOpsRouter(db, audit, notifications, jobs, authenticate, requireRole));

  app.use('/api/v1', apiV1);

  app.use((_req, res) => {
    res.status(404).json({
      success: false,
      data: null,
      error: { code: 'ERR_ROUTE_NOT_FOUND', message: 'API route not found' },
    });
  });

  app.use(errorHandler);

  return { app, ledger, transfers, payments, jobs };
}
