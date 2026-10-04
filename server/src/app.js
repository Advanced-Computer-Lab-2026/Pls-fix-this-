// Creates the Express app and registers middleware and routes
import express from 'express';
import morgan from 'morgan';
import cors from 'cors';
import routes from './routes.js';
import studentListRoutes from './modules/student_list/routes/studentList.routes.js'; 

const app = express();



app.use(morgan('dev'));
app.use(cors());
app.use(express.json());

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

export default app;
