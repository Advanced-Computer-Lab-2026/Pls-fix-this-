// Validates req[source] against a Joi schema; the controller receives clean, validated data
import { AppError } from '../errors/AppError.js';

export const validate = (schema, source = 'body') => (req, res, next) => {
  const { value, error } = schema.validate(req[source], { abortEarly: false, stripUnknown: true });
  if (error) return next(new AppError(400, error.details.map((d) => d.message).join(', ')));
  // Express 5 makes req.query a getter, so only body and params are reassigned
  if (source === 'query') Object.assign(req.query, value);
  else req[source] = value;
  next();
};
