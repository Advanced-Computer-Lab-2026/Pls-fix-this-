// Model: Mongoose schema and model
// Only fields, types and field rules. No calculations (creditHours is computed in the service).
import mongoose from 'mongoose';
import { COURSE_TYPES, MAJORS, SEASONS } from './courses.rules.js';

// One entry per major that takes this course, with its recommended semester
// e.g. DMET 502: [{ major: 'DMET', semester: 5 }, { major: 'CSEN', semester: 7 }]
const recommendedForSchema = new mongoose.Schema(
  {
    major: { type: String, enum: MAJORS, required: true },
    // Optional: electives and language courses have no fixed semester
    semester: { type: Number, min: 1, max: 10 },
  },
  { _id: false }
);

const courseSchema = new mongoose.Schema(
  {
    // e.g. "CSEN 102", "CHEMp 102"; unique across the catalogue
    code: { type: String, required: true, unique: true, trim: true },
    name: { type: String, required: true, trim: true },

    // Contact hours per week (2 hours = 1 lecture, tutorial or lab)
    lectureHours: { type: Number, default: 0, min: 0 },
    tutorialHours: { type: Number, default: 0, min: 0 },
    labHours: { type: Number, default: 0, min: 0 },
 
    // Total = lecture + tutorial + lab. Not an input: the service always calculates it
    // with calcCreditHours (courses.rules.js) and saves it here
    creditHours: { type: Number, required: true, min: 1 },
  
    // core, elective or huma 
    courseType: { type: String, enum: COURSE_TYPES, required: true },

    // e.g. "MET"
    faculty: { type: String, required: true, uppercase: true },

    recommendedFor: { type: [recommendedForSchema], default: [] },

    // Seasons the course is offered in: Winter, Spring and/or Summer
    offeringSeasons: { type: [{ type: String, enum: SEASONS }], default: [] },

    // References to other courses that must be passed first
    prerequisites: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Course' }],

    // Set when the course is deleted (req 21). The course is kept so its past offerings
    // still show it; it is hidden from the catalogue. null while the course is active.
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

export default mongoose.model('Course', courseSchema);
