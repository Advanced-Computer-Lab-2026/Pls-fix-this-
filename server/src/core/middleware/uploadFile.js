// Accepts one uploaded file (multipart/form-data) and keeps it in memory as req.file.buffer
// Generic plumbing, no GUC logic: the module's service decides what the file means.
import multer from 'multer';
import { AppError } from '../errors/AppError.js';

const MAX_BYTES = 1024 * 1024; // 1 MB is far more than a course catalogue needs

// uploadCsv('file'): the request must contain a .csv file in the form field "file"
export function uploadCsv(field = 'file') {
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_BYTES, files: 1 },
    fileFilter: (req, file, done) => {
      const isCsv = /\.csv$/i.test(file.originalname);
      done(isCsv ? null : new AppError(400, 'Only .csv files can be imported'), isCsv);
    },
  }).single(field);

  return (req, res, next) => {
    upload(req, res, (err) => {
      if (err) return next(err); // MulterError and AppError are formatted by the error handler
      if (!req.file) return next(new AppError(400, `Attach a CSV file in the form field "${field}"`));
      next();
    });
  };
}
