import { listAdvisors, lookupAdvisor, addAdvisor, removeAdvisor, assignAdvisor, getMyAdvisor } from './service.js';
import { AdvisorError } from './validation.js';

const fail = (err, res, next) =>
  err instanceof AdvisorError
    ? res.status(err.statusCode).json({ success: false, message: err.message })
    : next(err);

// GET /api/advisors   (the advisors currently in the advising system)
export const list = async (req, res, next) => {
  try {
    res.status(200).json({ success: true, data: await listAdvisors() });
  } catch (err) { fail(err, res, next); }
};

// GET /api/advisors/lookup?email=a@guc.edu.eg
export const lookup = async (req, res, next) => {
  try {
    res.status(200).json({ success: true, data: await lookupAdvisor(req.query.email) });
  } catch (err) { fail(err, res, next); }
};

// POST /api/advisors   body: { "gucEmail": "a@guc.edu.eg" }
export const add = async (req, res, next) => {
  try {
    res.status(201).json({
      success: true,
      data: await addAdvisor(req.body?.gucEmail, req.user), // req.user = the coordinator, named in the email
    });
  } catch (err) { fail(err, res, next); }
};

// DELETE /api/advisors?email=a@guc.edu.eg
export const remove = async (req, res, next) => {
  try {
    res.status(200).json({
      success: true,
      data: await removeAdvisor(req.query.email, req.user), // req.user = the coordinator, named in the email
    });
  } catch (err) { fail(err, res, next); }
};

// PUT /api/advisors/students/:studentId   body: { "advisorId": "<advisor _id>" }
export const assign = async (req, res, next) => {
  try {
    res.status(200).json({
      success: true,
      data: await assignAdvisor(req.params.studentId, req.body?.advisorId, req.user?.id),
    });
  } catch (err) { fail(err, res, next); }
};

// GET /api/advisors/mine   (advising student: their own advisor)
export const mine = async (req, res, next) => {
  try {
    res.status(200).json({ success: true, data: await getMyAdvisor(req.user?.id) });
  } catch (err) { fail(err, res, next); }
};