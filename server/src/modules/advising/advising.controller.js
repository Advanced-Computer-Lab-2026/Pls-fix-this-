// Controller: reads the request, calls the service, sends the response
import * as advisingService from './advising.service.js';

export async function listStudents(req, res) {
  const students = await advisingService.listAdvisingStudents(req.query);
  res.json({ students });
}

export async function getStudent(req, res) {
  const student = await advisingService.getAdvisingStudent(req.params.id);
  res.json({ student });
}
