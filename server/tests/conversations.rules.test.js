// Unit tests for the advisor chat rules (pure, no database)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  changeBlocker, chatBlocker, isActive, messageNotification, previewOf, publicMessage, sideOf,
} from '../src/modules/conversations/conversations.rules.js';

const advisor = { _id: 'a1', role: 'advisor', fullName: 'Dr. A', isActive: true };
const other = { _id: 'a2', role: 'advisor', fullName: 'Dr. B', isActive: true };
const student = { _id: 's1', role: 'student', studentType: 'advising', advisorId: 'a1', isActive: true };
const conversation = { student: 's1', advisor: 'a1' };

describe('advisor chat rules', () => {
  it('sideOf: only the two people of a conversation have a side', () => {
    assert.equal(sideOf(conversation, 's1'), 'student');
    assert.equal(sideOf(conversation, 'a1'), 'advisor');
    assert.equal(sideOf(conversation, 'x'), null);
  });

  it('chatBlocker: an advising student and their current, active advisor only', () => {
    assert.equal(chatBlocker(student, advisor), null);
    assert.equal(chatBlocker({ ...student, advisorId: { _id: 'a1', fullName: 'Dr. A' } }, advisor), null, 'a populated advisorId counts');
    assert.match(chatBlocker(student, other), /not this student's current advisor/);
    assert.match(chatBlocker({ ...student, studentType: 'normal' }, advisor), /advising students/);
    assert.match(chatBlocker(student, { ...advisor, role: 'coordinator' }), /their advisor/);
    assert.match(chatBlocker({ ...student, isActive: false }, advisor), /deactivated/);
  });

  it('isActive: read-only once the advisor changes (reassigned or a cover)', () => {
    assert.equal(isActive(conversation, student, advisor), true);
    assert.equal(isActive(conversation, { ...student, advisorId: 'a2' }, advisor), false);
  });

  it('changeBlocker: own message, not seen, not deleted, active conversation', () => {
    const message = { sender: 's1', readAt: null, deletedAt: null };
    assert.equal(changeBlocker(message, 's1', true), null);
    assert.match(changeBlocker(message, 'a1', true), /your own/);
    assert.match(changeBlocker({ ...message, readAt: new Date() }, 's1', true), /already seen/);
    assert.match(changeBlocker({ ...message, deletedAt: new Date() }, 's1', true), /deleted/);
    assert.match(changeBlocker(message, 's1', false), /read-only/);
  });

  it('publicMessage: a deleted message keeps its place, not its text', () => {
    const at = new Date();
    const shown = publicMessage({ _id: 'm1', conversation: 'c1', sender: 's1', body: 'secret', readAt: null, editedAt: at, deletedAt: at, createdAt: at }, 's1');
    assert.equal(shown.body, '');
    assert.equal(shown.deleted, true);
    assert.equal(shown.edited, false);
    assert.equal(shown.mine, true);
    assert.equal(publicMessage({ _id: 'm2', sender: 'a1', body: 'hi', readAt: at }, 's1').seen, true);
  });

  it('previewOf and messageNotification: one line, cut at 80 characters', () => {
    assert.equal(previewOf('a\n  b'), 'a b');
    assert.equal(previewOf('x'.repeat(100)).length, 80);
    assert.deepEqual(messageNotification('Dr. A', 1, 'Hello'), { title: 'New message from Dr. A', message: '1 unread message: “Hello”' });
    assert.equal(messageNotification('Dr. A', 3, 'Hi').title, 'New messages from Dr. A');
  });
});
