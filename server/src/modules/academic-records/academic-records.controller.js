// Controller: reads the request, calls the service, sends the response
import * as service from './academic-records.service.js';

// Req 54
export async function getAcademicHistory(req, res) {
  res.json(await service.getAcademicHistory(req.user, req.params.studentId));
}

// Req 55: years the student attended, for the year selector
export async function listAttendedYears(req, res) {
  res.json({ years: await service.listAttendedYears(req.user, req.params.studentId) });
}

// Req 55
export async function getTranscript(req, res) {
  res.json(await service.getTranscript(req.user, req.params.studentId, req.query.year));
}

// Req 56
export async function downloadTranscriptPdf(req, res) {
  const { studentId } = req.params;
  const { year } = req.query;
  // Load first so permission/404 errors become JSON before any PDF bytes are sent
  const transcript = await service.getTranscript(req.user, studentId, year);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="transcript-${studentId}-${year}.pdf"`);
  service.writeTranscriptPdf(transcript, res);
}
