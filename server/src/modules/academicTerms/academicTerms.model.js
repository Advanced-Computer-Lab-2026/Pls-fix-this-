// Model: an academic term and its registration / advising-season dates
import mongoose from 'mongoose';

// Summer has two separate rounds: Round 1 in July, Round 2 in August
export const SEASONS = ['Winter', 'Spring', 'Summer Round 1', 'Summer Round 2'];

const academicTermSchema = new mongoose.Schema(
  {
    academicYear: { type: String, required: true, trim: true, match: /^\d{4}\/\d{4}$/ }, // e.g. "2026/2027"
    season: { type: String, required: true, enum: SEASONS },

    startDate: { type: Date, required: true },
    endDate: { type: Date, required: true },
    teachingStartDate: { type: Date, required: true },
    teachingEndDate: { type: Date, required: true },
    registrationStartDate: { type: Date, required: true },
    registrationEndDate: { type: Date, required: true },
    advisingDeadline: { type: Date, required: true },
    swapDeadline: { type: Date, required: true }, // normal-student whole-schedule swap
  },
  { timestamps: true, id: false, toJSON: { virtuals: true }, toObject: { virtuals: true } }
);

// One term per season per academic year (needed to find "the previous Winter term" etc.)
academicTermSchema.index({ academicYear: 1, season: 1 }, { unique: true });

academicTermSchema.virtual('name').get(function () {
  return `${this.season} ${this.academicYear}`;
});

export default mongoose.model('AcademicTerm', academicTermSchema);
