// Fills the Instructor table (there are no instructor endpoints; this is the only way in)
// Safe to run more than once: instructors that already exist (same email) are skipped.
// Run from server/: node seed/createInstructors.js
import 'dotenv/config';
import mongoose from 'mongoose';
import Instructor from '../src/modules/courseOfferings/instructors.model.js';

// The model has no lecturer/TA field: the title in the name tells them apart (Dr. lecturer, Eng. TA)
const instructors = [
  // Used by the Teams 3 & 4 test checklist (docs/UI_PLAN_TEAMS_3_4.md)
  { name: 'Test Lecturer 1', email: 'test.lecturer1@guc.edu.eg' },
  { name: 'Test Lecturer 2', email: 'test.lecturer2@guc.edu.eg' },
  { name: 'Test TA 1', email: 'test.ta1@guc.edu.eg' },
  { name: 'Test TA 2', email: 'test.ta2@guc.edu.eg' },
  // Lecturers
  { name: 'Dr. Amr Fathy', email: 'amr.fathy@guc.edu.eg' },
  { name: 'Dr. Rania Ezzat', email: 'rania.ezzat@guc.edu.eg' },
  { name: 'Dr. Tamer Nabil', email: 'tamer.nabil@guc.edu.eg' },
  { name: 'Dr. Hana Lotfy', email: 'hana.lotfy@guc.edu.eg' },
  { name: 'Dr. Waleed Sherif', email: 'waleed.sherif@guc.edu.eg' },
  { name: 'Dr. Mona Ragab', email: 'mona.ragab@guc.edu.eg' },
  // Teaching assistants
  { name: 'Eng. Ziad Hamdy', email: 'ziad.hamdy@guc.edu.eg' },
  { name: 'Eng. Farida Adel', email: 'farida.adel@guc.edu.eg' },
  { name: 'Eng. Mostafa Gamal', email: 'mostafa.gamal@guc.edu.eg' },
  { name: 'Eng. Yasmin Fouad', email: 'yasmin.fouad@guc.edu.eg' },
  { name: 'Eng. Ali Hesham', email: 'ali.hesham@guc.edu.eg' },
  { name: 'Eng. Nada Samy', email: 'nada.samy@guc.edu.eg' },
];

await mongoose.connect(process.env.MONGO_URI);

for (const data of instructors) {
  const existing = await Instructor.findOne({ email: data.email });
  const instructor = existing ?? (await Instructor.create(data));
  console.log(`${existing ? 'exists ' : 'created'}  ${instructor._id}  ${instructor.name} <${instructor.email}>`);
}

await mongoose.disconnect();
