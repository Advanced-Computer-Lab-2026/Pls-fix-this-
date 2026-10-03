// Creates the Express app and registers middleware and routes
import express from 'express';
import morgan from 'morgan';
import cors from 'cors';
import routes from './routes.js';
import { notFound, errorHandler } from './core/middleware/errorHandler.js';

const app = express();

app.use(morgan('dev'));
app.use(cors());
app.use(express.json());

app.get('/api/health', (req, res) => res.json({ ok: true }));

// Every module's routes, mounted under /api
app.use('/api', routes);

app.use(notFound);
app.use(errorHandler);

export default app;
