// Controller: reads the request, calls the service, sends the response
import * as advisingService from './advising.service.js';

export async function listStudents(req, res) {
  const students = await advisingService.listAdvisingStudents();
  res.json({ students });
}
