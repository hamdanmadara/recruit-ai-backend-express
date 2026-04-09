import express from 'express';
import cors from 'cors';
import path from 'path';
import { env } from './config/env';
import { testConnection } from './config/database';
import { ensureBucketExists } from './config/storage';
import { ensureVectorIndex } from './config/vector';
import { errorHandler } from './middleware/errorHandler';
import routes from './routes';

const app = express();

// Middleware
app.use(cors({ origin: env.corsOrigins, credentials: true }));
app.use(express.json({ limit: '10mb' }));

// Serve test UI
app.use(express.static(path.resolve(__dirname, 'public')));

// Routes
app.use('/api', routes);

// Error handler
app.use(errorHandler);

// Start server
async function start() {
  try {
    await testConnection();
    await ensureBucketExists();
    console.log('Storage bucket ready');
    await ensureVectorIndex();
    console.log('Vector index ready');
    app.listen(env.port, () => {
      console.log(`Server running on http://localhost:${env.port}`);
      console.log(`Test UI: http://localhost:${env.port}`);
      console.log(`Environment: ${env.nodeEnv}`);
    });
  } catch (err) {
    console.error('Failed to start server:', err);
    process.exit(1);
  }
}

start();
