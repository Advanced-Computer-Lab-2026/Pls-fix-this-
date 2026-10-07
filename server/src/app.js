// Creates the Express app and registers middleware and routes
import express from 'express';
import morgan from 'morgan';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import routes from './routes.js';
import studentListRoutes from './modules/student_list/routes/studentList.routes.js'; 
import { notFound, errorHandler } from './core/middleware/errorHandler.js';
import { allowedOrigins } from './config/auth.js';

const app = express();



app.use(morgan('dev'));
// Credentials are allowed so the browser sends the refresh-token cookie. Retry-After is exposed so
// the frontend can read how long to wait after a 429; browsers hide it from other origins otherwise.
app.use(
  cors({
    origin: (origin, done) => done(null, allowedOrigins()),
    credentials: true,
    exposedHeaders: ['Retry-After'],
  })
);
app.use(express.json());
app.use(cookieParser());

app.get('/api/health', (req, res) => res.json({ ok: true }));



// Every module's routes, mounted under /api
app.use('/api', routes);


  
app.use('/api/students', studentListRoutes);

// Not found
app.use((req, res) => {
  res.status(404).json({ message: 'Not Found' });
});

// Error handler
app.use((err, req, res, next) => {
  console.error(err);
  res.status(err.status || 500).json({ message: err.message || 'Server Error' });
});

//app.use(notFound);
//app.use(errorHandler);
//>>>>>>> origin/Team_1

export default app;
