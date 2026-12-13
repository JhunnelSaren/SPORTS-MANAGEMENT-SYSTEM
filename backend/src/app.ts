import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { env } from './config/env.js';
import { errorHandler } from './middleware/errorHandler.js';
import { adminRouter } from './routes/admin.routes.js';
import { athletesRouter } from './routes/athletes.routes.js';
import { attendanceRouter } from './routes/attendance.routes.js';
import { authRouter } from './routes/auth.routes.js';
import { coachesRouter } from './routes/coaches.routes.js';
import { communicationsRouter } from './routes/communications.routes.js';
import { competitionsRouter } from './routes/competitions.routes.js';
import { dashboardRouter } from './routes/dashboard.routes.js';
import { equipmentRouter } from './routes/equipment.routes.js';
import { facilitiesRouter } from './routes/facilities.routes.js';
import { healthRouter } from './routes/health.routes.js';
import { medicalRouter } from './routes/medical.routes.js';
import { performanceRouter } from './routes/performance.routes.js';
import { reportsRouter } from './routes/reports.routes.js';
import { resultsRouter } from './routes/results.routes.js';
import { schedulesRouter } from './routes/schedules.routes.js';
import { sportsTeamsRouter } from './routes/sportsTeams.routes.js';

export function createApp() {
  const app = express();

  app.use(helmet({ crossOriginResourcePolicy: false }));
  app.use(
    cors({
      origin: env.corsOrigins.includes('*') ? true : env.corsOrigins,
      credentials: true,
    })
  );
  app.use(express.json({ limit: '2mb' }));

  app.use('/api', healthRouter);
  app.use('/api/auth', authRouter);
  app.use('/api/dashboard', dashboardRouter);
  app.use('/api/athletes', athletesRouter);
  app.use('/api/coaches', coachesRouter);
  app.use('/api', sportsTeamsRouter);
  app.use('/api', competitionsRouter);
  app.use('/api', schedulesRouter);
  app.use('/api', resultsRouter);
  app.use('/api/performance', performanceRouter);
  app.use('/api/attendance', attendanceRouter);
  app.use('/api/equipment', equipmentRouter);
  app.use('/api/facilities', facilitiesRouter);
  app.use('/api/medical', medicalRouter);
  app.use('/api', communicationsRouter);
  app.use('/api/reports', reportsRouter);
  app.use('/api', adminRouter);

  app.use((_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  app.use(errorHandler);
  return app;
}
