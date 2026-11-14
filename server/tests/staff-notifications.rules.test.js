// Unit tests for the staff-notification wording (req 119). No database.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  studentLabel, advisorAssignedNotification, slotChangeNotification,
} from '../src/modules/staff-notifications/staff-notifications.rules.js';

const omar = { fullName: 'Omar Ali', studentId: '58-1001' };

describe('studentLabel', () => {
  it('names the student by name and ID, or whatever is known', () => {
    assert.equal(studentLabel(omar), 'Omar Ali (58-1001)');
    assert.equal(studentLabel({ fullName: 'Omar Ali' }), 'Omar Ali');
    assert.equal(studentLabel({ studentId: '58-1001' }), '58-1001');
    assert.equal(studentLabel(null), 'A student');
  });
});

describe('advisorAssignedNotification (req 119)', () => {
  it('tells the Advisor which student was assigned', () => {
    assert.deepEqual(advisorAssignedNotification(omar), {
      title: 'New advising student assigned',
      message: 'Omar Ali (58-1001) has been assigned to you as an advising student.',
    });
  });
});

describe('slotChangeNotification (req 119)', () => {
  it('says a request was submitted and waits for a response', () => {
    assert.deepEqual(slotChangeNotification('submitted', omar, { courseCode: 'CSEN 401', componentType: 'Tutorial' }), {
      title: 'Slot-change request submitted',
      message: 'Omar Ali (58-1001) submitted a slot-change request for the CSEN 401 tutorial. It is waiting for your response.',
    });
  });

  it('says a request was withdrawn and needs no response', () => {
    assert.deepEqual(slotChangeNotification('withdrawn', omar, { courseCode: 'CSEN 401' }), {
      title: 'Slot-change request withdrawn',
      message: 'Omar Ali (58-1001) withdrew their slot-change request for a CSEN 401 slot. No response is needed.',
    });
    assert.match(slotChangeNotification('withdrawn', omar).message, /for a slot\./);
  });

  it('refuses an unknown event', () => {
    assert.throws(() => slotChangeNotification('approved', omar), /Unknown slot-change event/);
  });
});