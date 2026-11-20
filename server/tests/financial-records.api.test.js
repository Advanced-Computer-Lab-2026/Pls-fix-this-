import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { connectTestDb, clearTestDb, dropTestDb, buildIndexes } from './helpers/testDb.js';
import { createUser, login, api, assertError } from './helpers/authFixtures.js';
import FinancialRecord from '../src/modules/payments/financialRecord.model.js';
import Payment from '../src/modules/payments/payment.model.js';
import DeferredCharge from '../src/modules/payments/deferredCharge.model.js';
import Course from '../src/modules/courses/courses.model.js';

describe('Financial Records API (Reqs 100, 101, 127)', () => {
  let coordinatorToken;
  let adminToken;
  let studentToken;
  let advisorToken;

  let testStudent;
  let testCourse1;
  let testCourse2;
  let sampleExtraHoursRequestId1;
  let sampleExtraHoursRequestId2;

  let record1;
  let record2;
  let record3;

  before(async () => {
    await connectTestDb();
    await buildIndexes();
    await clearTestDb();

    const [coordinator, admin, student, advisor] = await Promise.all([
      createUser('coordinator'),
      createUser('administrator'),
      createUser('student', { studentId: '61-9999', fullName: 'Student Test Financial' }),
      createUser('advisor'),
    ]);

    testStudent = student;

    const [cRes, aRes, sRes, advRes] = await Promise.all([
      login(coordinator),
      login(admin),
      login(student),
      login(advisor),
    ]);

    coordinatorToken = cRes.accessToken;
    adminToken = aRes.accessToken;
    studentToken = sRes.accessToken;
    advisorToken = advRes.accessToken;

    testCourse1 = await Course.create({
      code: 'CSEN 801',
      name: 'Advanced Software Lab',
      lectureHours: 2,
      tutorialHours: 2,
      labHours: 2,
      creditHours: 6,
      courseType: 'core',
      faculty: 'MET',
      recommendedFor: [{ major: 'CSEN', semester: 7 }],
      offeringSeasons: ['Winter'],
    });

    testCourse2 = await Course.create({
      code: 'CSEN 802',
      name: 'Cloud Computing Lab',
      lectureHours: 2,
      tutorialHours: 2,
      labHours: 0,
      creditHours: 4,
      courseType: 'core',
      faculty: 'MET',
      recommendedFor: [{ major: 'CSEN', semester: 7 }],
      offeringSeasons: ['Winter'],
    });

    sampleExtraHoursRequestId1 = new mongoose.Types.ObjectId();
    sampleExtraHoursRequestId2 = new mongoose.Types.ObjectId();
  });

  after(async () => {
    await dropTestDb();
  });

  beforeEach(async () => {
    await FinancialRecord.deleteMany({});
    await Payment.deleteMany({});
    await DeferredCharge.deleteMany({});

    // Seed test records with distinct dates, settlement options, and statuses
    // Record 1: Paid via wallet, pay_now, older date
    record1 = await FinancialRecord.create({
      reference: 'FIN-000001',
      extraHoursRequest: sampleExtraHoursRequestId1,
      student: testStudent._id,
      items: [
        {
          course: testCourse1._id,
          courseCode: testCourse1.code,
          creditHours: 3,
          pricePerHour: 100000, // 1000 EGP in piasters
          subtotal: 300000,
        },
      ],
      totalAmount: 300000,
      settlementOption: 'pay_now',
      status: 'paid',
      createdAt: new Date('2026-11-01T10:00:00Z'),
    });

    await Payment.create({
      reference: 'PAY-000001',
      financialRecord: record1._id,
      student: testStudent._id,
      method: 'wallet',
      amount: 300000,
      status: 'paid',
      paidAt: new Date('2026-11-01T10:05:00Z'),
    });

    // Record 2: Deferred to next installment, deferred, middle date
    record2 = await FinancialRecord.create({
      reference: 'FIN-000002',
      extraHoursRequest: sampleExtraHoursRequestId2,
      student: testStudent._id,
      items: [
        {
          course: testCourse2._id,
          courseCode: testCourse2.code,
          creditHours: 2,
          pricePerHour: 80000, // 800 EGP in piasters
          subtotal: 160000,
        },
      ],
      totalAmount: 160000,
      settlementOption: 'next_installment',
      status: 'deferred',
      createdAt: new Date('2026-11-05T12:00:00Z'),
    });

    await DeferredCharge.create({
      reference: 'DEF-000001',
      financialRecord: record2._id,
      student: testStudent._id,
      amount: 160000,
      installmentLabel: 'Fall 2026 Installment 2',
      status: 'pending',
    });

    // Record 3: Awaiting payment choice, null settlement, newer date
    record3 = await FinancialRecord.create({
      reference: 'FIN-000003',
      extraHoursRequest: new mongoose.Types.ObjectId(),
      student: testStudent._id,
      items: [
        {
          course: testCourse1._id,
          courseCode: testCourse1.code,
          creditHours: 1,
          pricePerHour: 100000,
          subtotal: 100000,
        },
      ],
      totalAmount: 100000,
      settlementOption: null,
      status: 'awaiting_payment_choice',
      createdAt: new Date('2026-11-10T09:00:00Z'),
    });
  });

  describe('Access Control', () => {
    it('rejects unauthenticated requests with 401', async () => {
      const res = await api().get('/api/financial-records');
      assertError(res, 401, 'Not authenticated');
    });

    it('rejects student role with 403', async () => {
      const res = await api()
        .get('/api/financial-records')
        .set('Authorization', `Bearer ${studentToken}`);
      assertError(res, 403, 'Forbidden');
    });

    it('rejects advisor role with 403', async () => {
      const res = await api()
        .get('/api/financial-records')
        .set('Authorization', `Bearer ${advisorToken}`);
      assertError(res, 403, 'Forbidden');
    });

    it('allows coordinator to list records', async () => {
      const res = await api()
        .get('/api/financial-records')
        .set('Authorization', `Bearer ${coordinatorToken}`);
      assert.equal(res.status, 200);
      assert.equal(res.body.success, true);
      assert.equal(res.body.data.length, 3);
    });

    it('allows administrator to list records', async () => {
      const res = await api()
        .get('/api/financial-records')
        .set('Authorization', `Bearer ${adminToken}`);
      assert.equal(res.status, 200);
      assert.equal(res.body.success, true);
      assert.equal(res.body.data.length, 3);
    });
  });

  describe('Req 100: Filtering by Date, Settlement Option and Status', () => {
    it('filters by status: paid', async () => {
      const res = await api()
        .get('/api/financial-records?status=paid')
        .set('Authorization', `Bearer ${coordinatorToken}`);
      assert.equal(res.status, 200);
      assert.equal(res.body.data.length, 1);
      assert.equal(res.body.data[0].reference, 'FIN-000001');
      assert.equal(res.body.data[0].status, 'paid');
    });

    it('filters by status: deferred', async () => {
      const res = await api()
        .get('/api/financial-records?status=deferred')
        .set('Authorization', `Bearer ${coordinatorToken}`);
      assert.equal(res.status, 200);
      assert.equal(res.body.data.length, 1);
      assert.equal(res.body.data[0].reference, 'FIN-000002');
      assert.equal(res.body.data[0].status, 'deferred');
    });

    it('filters by settlementOption: pay_now', async () => {
      const res = await api()
        .get('/api/financial-records?settlementOption=pay_now')
        .set('Authorization', `Bearer ${coordinatorToken}`);
      assert.equal(res.status, 200);
      assert.equal(res.body.data.length, 1);
      assert.equal(res.body.data[0].reference, 'FIN-000001');
    });

    it('filters by settlementOption: next_installment', async () => {
      const res = await api()
        .get('/api/financial-records?settlementOption=next_installment')
        .set('Authorization', `Bearer ${coordinatorToken}`);
      assert.equal(res.status, 200);
      assert.equal(res.body.data.length, 1);
      assert.equal(res.body.data[0].reference, 'FIN-000002');
    });

    it('filters by date range: records between 2026-11-04 and 2026-11-06', async () => {
      const res = await api()
        .get('/api/financial-records?startDate=2026-11-04&endDate=2026-11-06')
        .set('Authorization', `Bearer ${coordinatorToken}`);
      assert.equal(res.status, 200);
      assert.equal(res.body.data.length, 1);
      assert.equal(res.body.data[0].reference, 'FIN-000002');
    });

    it('combines filters: settlementOption=pay_now and status=paid', async () => {
      const res = await api()
        .get('/api/financial-records?settlementOption=pay_now&status=paid')
        .set('Authorization', `Bearer ${coordinatorToken}`);
      assert.equal(res.status, 200);
      assert.equal(res.body.data.length, 1);
      assert.equal(res.body.data[0].reference, 'FIN-000001');
    });

    it('returns empty list when filter matches nothing', async () => {
      const res = await api()
        .get('/api/financial-records?status=refunded')
        .set('Authorization', `Bearer ${coordinatorToken}`);
      assert.equal(res.status, 200);
      assert.equal(res.body.data.length, 0);
      assert.equal(res.body.pagination.total, 0);
    });
  });

  describe('Req 99: Search by Student ID, Request ID, Transaction Reference, or Deferred Reference', () => {
    it('searches by record reference', async () => {
      const res = await api()
        .get('/api/financial-records?search=FIN-000002')
        .set('Authorization', `Bearer ${coordinatorToken}`);
      assert.equal(res.status, 200);
      assert.equal(res.body.data.length, 1);
      assert.equal(res.body.data[0].reference, 'FIN-000002');
    });

    it('searches by transaction reference PAY-000001', async () => {
      const res = await api()
        .get('/api/financial-records?search=PAY-000001')
        .set('Authorization', `Bearer ${coordinatorToken}`);
      assert.equal(res.status, 200);
      assert.equal(res.body.data.length, 1);
      assert.equal(res.body.data[0].reference, 'FIN-000001');
    });

    it('searches by deferred charge reference DEF-000001', async () => {
      const res = await api()
        .get('/api/financial-records?search=DEF-000001')
        .set('Authorization', `Bearer ${coordinatorToken}`);
      assert.equal(res.status, 200);
      assert.equal(res.body.data.length, 1);
      assert.equal(res.body.data[0].reference, 'FIN-000002');
    });

    it('searches by student ID 61-9999', async () => {
      const res = await api()
        .get('/api/financial-records?search=61-9999')
        .set('Authorization', `Bearer ${coordinatorToken}`);
      assert.equal(res.status, 200);
      assert.equal(res.body.data.length, 3);
    });
  });

  describe('Req 101: View and Select an Extra-Hours Financial Record Details', () => {
    it('returns full record details for an existing record by ID', async () => {
      const res = await api()
        .get(`/api/financial-records/${record1._id}`)
        .set('Authorization', `Bearer ${coordinatorToken}`);
      assert.equal(res.status, 200);
      assert.equal(res.body.success, true);

      const record = res.body.data;
      assert.equal(record.reference, 'FIN-000001');
      assert.equal(record.totalAmount, 300000);
      assert.equal(record.totalEGP, 3000);
      assert.equal(record.formattedTotal, '3,000.00 EGP');
      assert.equal(record.status, 'paid');
      assert.equal(record.statusLabel, 'Paid');
      assert.equal(record.settlementOption, 'pay_now');
      assert.equal(record.settlementLabel, 'Pay now');

      // Student info
      assert.equal(record.student.studentId, '61-9999');
      assert.equal(record.student.fullName, 'Student Test Financial');

      // Items info
      assert.equal(record.items.length, 1);
      assert.equal(record.items[0].courseCode, 'CSEN 801');
      assert.equal(record.items[0].creditHours, 3);
      assert.equal(record.items[0].pricePerHour, 100000);
      assert.equal(record.items[0].subtotal, 300000);

      // Payment details
      assert.ok(record.payment);
      assert.equal(record.payment.reference, 'PAY-000001');
      assert.equal(record.payment.method, 'wallet');
      assert.equal(record.payment.status, 'paid');
    });

    it('returns deferred charge details for deferred record', async () => {
      const res = await api()
        .get(`/api/financial-records/${record2._id}`)
        .set('Authorization', `Bearer ${adminToken}`);
      assert.equal(res.status, 200);
      const record = res.body.data;
      assert.equal(record.reference, 'FIN-000002');
      assert.ok(record.deferredCharge);
      assert.equal(record.deferredCharge.reference, 'DEF-000001');
      assert.equal(record.deferredCharge.installmentLabel, 'Fall 2026 Installment 2');
    });

    it('returns 404 for non-existent record ID', async () => {
      const fakeId = new mongoose.Types.ObjectId();
      const res = await api()
        .get(`/api/financial-records/${fakeId}`)
        .set('Authorization', `Bearer ${coordinatorToken}`);
      assertError(res, 404, 'Financial record not found');
    });
  });

  describe('Req 88: Advising Student Views Coordinator-Approved Extra-Hours Request Details', () => {
    let otherStudent;
    let otherStudentToken;

    before(async () => {
      otherStudent = await createUser('student', { studentId: '62-1111', fullName: 'Other Student' });
      const res = await login(otherStudent);
      otherStudentToken = res.accessToken;
    });

    it('allows student to view their own approved extra-hours request details by financial record ID', async () => {
      const res = await api()
        .get(`/api/financial-records/${record1._id}`)
        .set('Authorization', `Bearer ${studentToken}`);
      assert.equal(res.status, 200);
      assert.equal(res.body.success, true);

      const data = res.body.data;
      assert.equal(data.reference, 'FIN-000001');
      assert.equal(data.totalAmount, 300000);
      assert.equal(data.totalEGP, 3000);
      assert.equal(data.formattedTotal, '3,000.00 EGP');

      // Check itemized courses breakdown
      assert.ok(Array.isArray(data.items));
      assert.equal(data.items.length, 1);
      const item = data.items[0];
      assert.equal(item.courseCode, 'CSEN 801');
      assert.equal(item.creditHours, 3);
      assert.equal(item.pricePerHour, 100000);
      assert.equal(item.pricePerHourEGP, 1000);
      assert.equal(item.formattedPricePerHour, '1,000.00 EGP');
      assert.equal(item.subtotal, 300000);
      assert.equal(item.subtotalEGP, 3000);
      assert.equal(item.formattedSubtotal, '3,000.00 EGP');
    });

    it('allows student to view their own record by human-readable reference (FIN-000001)', async () => {
      const res = await api()
        .get('/api/financial-records/FIN-000001')
        .set('Authorization', `Bearer ${studentToken}`);
      assert.equal(res.status, 200);
      assert.equal(res.body.data.reference, 'FIN-000001');
    });

    it('allows student to view their own record by extraHoursRequest ID', async () => {
      const res = await api()
        .get(`/api/financial-records/${sampleExtraHoursRequestId1}`)
        .set('Authorization', `Bearer ${studentToken}`);
      assert.equal(res.status, 200);
      assert.equal(res.body.data.reference, 'FIN-000001');
    });

    it('forbids a student from viewing another student extra-hours request', async () => {
      const res = await api()
        .get(`/api/financial-records/${record1._id}`)
        .set('Authorization', `Bearer ${otherStudentToken}`);
      assertError(res, 403, 'You can only view your own extra-hours requests');
    });

    it('allows student to list their approved extra-hours requests via /my-approved', async () => {
      const res = await api()
        .get('/api/financial-records/my-approved')
        .set('Authorization', `Bearer ${studentToken}`);
      assert.equal(res.status, 200);
      assert.equal(res.body.success, true);
      assert.ok(Array.isArray(res.body.data));
      assert.equal(res.body.data.length, 3);
      assert.ok(res.body.data[0].items.length > 0);
    });
  });

  describe('Req 90: Advising Student Chooses Settlement Option', () => {
    it('allows student to choose pay_now option', async () => {
      const record = seededRecords[0];
      const res = await api()
        .post(`/api/financial-records/${record._id}/settlement-choice`)
        .set('Authorization', `Bearer ${studentToken}`)
        .send({ settlementOption: 'pay_now' });

      assert.equal(res.status, 200);
      assert.equal(res.body.success, true);
      assert.equal(res.body.data.settlementOption, 'pay_now');
      assert.equal(res.body.data.status, 'awaiting_payment');
    });

    it('rejects invalid settlementOption values', async () => {
      const record = seededRecords[1];
      const res = await api()
        .post(`/api/financial-records/${record._id}/settlement-choice`)
        .set('Authorization', `Bearer ${studentToken}`)
        .send({ settlementOption: 'crypto' });

      assert.equal(res.status, 400);
    });

    it('forbids another student from choosing settlement option', async () => {
      const record = seededRecords[1];
      const res = await api()
        .post(`/api/financial-records/${record._id}/settlement-choice`)
        .set('Authorization', `Bearer ${otherStudentToken}`)
        .send({ settlementOption: 'next_installment' });

      assert.equal(res.status, 403);
    });

    it('prevents changing settlement option once already moved out of awaiting_payment_choice', async () => {
      // seededRecords[0] was moved to awaiting_payment in the first test
      const record = seededRecords[0];
      const res = await api()
        .post(`/api/financial-records/${record._id}/settlement-choice`)
        .set('Authorization', `Bearer ${studentToken}`)
        .send({ settlementOption: 'next_installment' });

      assert.equal(res.status, 409);
    });
  });

  describe('Req 127: Export Filtered Extra-Hours Financial Records', () => {
    it('exports filtered financial records as a PDF document', async () => {
      const res = await api()
        .get('/api/financial-records/export?status=paid')
        .set('Authorization', `Bearer ${coordinatorToken}`);
      assert.equal(res.status, 200);
      assert.equal(res.headers['content-type'], 'application/pdf');
      assert.match(res.headers['content-disposition'], /attachment; filename="financial-records\.pdf"/);
      assert.ok(res.body);
    });

    it('exports all records when unfiltered', async () => {
      const res = await api()
        .get('/api/financial-records/export')
        .set('Authorization', `Bearer ${adminToken}`);
      assert.equal(res.status, 200);
      assert.equal(res.headers['content-type'], 'application/pdf');
    });
  });
});
