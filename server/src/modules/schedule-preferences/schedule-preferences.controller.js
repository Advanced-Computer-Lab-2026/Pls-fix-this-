// Controller: reads the request, calls the service, sends the response
import * as service from './schedule-preferences.service.js';

// Req 57: the student's own preferences for a term (preferences is null if none submitted)
export async function getMyPreferences(req, res) {
  res.json(await service.getMyPreferences(req.user, req.params.termId));
}

// Req 57: submit or replace the student's preferences for a term
export async function submitMyPreferences(req, res) {
  res.json(await service.submitMyPreferences(req.user, req.params.termId, req.body));
}

// Req 58: an Advisor / Coordinator views one advising student's preferences for a term
export async function getStudentPreferences(req, res) {
  res.json(await service.getStudentPreferences(req.user, req.params.studentId, req.params.termId));
}
