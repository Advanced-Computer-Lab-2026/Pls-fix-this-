// Formats every error response the same way: { message } (plus { errors } when the error has details)
import multer from 'multer';
import { AppError } from '../errors/AppError.js';

export function notFound(req, res) {
  res.status(404).json({ message: 'Not Found' });
}

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, next) {
  if (err instanceof AppError) {
    const body = { message: err.message };
    if (err.details !== undefined) body.errors = err.details;
    return res.status(err.status).json(body);
  }
  // File uploads: too large, too many files, wrong field name
  if (err instanceof multer.MulterError) {
    return res.status(400).json({ message: `Upload failed: ${err.message}` });
  }
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ message: 'Invalid JSON body' });
  }
  if (err.name === 'CastError') {
    return res.status(400).json({ message: `Invalid ${err.path}: ${err.value}` });
  }
  if (err.name === 'ValidationError') {
    const message = Object.values(err.errors).map((e) => e.message).join(', ');
    return res.status(400).json({ message });
  }
  if (err.code === 11000) {
    const fields = Object.keys(err.keyValue || {}).join(', ');
    return res.status(409).json({ message: `Duplicate value for ${fields}` });
  }
  console.error(err);
  res.status(500).json({ message: 'Server Error' });
}
