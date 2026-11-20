import mongoose from 'mongoose';

const { Schema } = mongoose;
const { ObjectId } = Schema.Types;

// One course in an advising student's draft schedule (req 71; Team 5's req 63 adds the mandatory
// ones). A course is added before its lecture, tutorial and lab slots are picked, so the draft's
// courses can't be worked out from its slots. Code, name and credit hours are not copied here:
// they belong to the course and are looked up when the draft is shown.
const scheduleCourseSchema = new Schema(
  {
    scheduleId: { type: ObjectId, ref: 'Schedule', required: true },
    course:     { type: ObjectId, ref: 'Course', required: true },
    offering:   { type: ObjectId, ref: 'CourseOffering', required: true }, // its slots come from this offering
    mandatory:  { type: Boolean, default: false },                         // false: added by req 71
    addedBy:    { type: ObjectId, ref: 'User' },
  },
  { timestamps: true }
);
// A course is in a draft at most once, even if two requests arrive together
scheduleCourseSchema.index({ scheduleId: 1, course: 1 }, { unique: true });

export const ScheduleCourse =
  mongoose.models.ScheduleCourse || mongoose.model('ScheduleCourse', scheduleCourseSchema, 'scheduleCourses');
