// Unit tests for the advisor chat rules (pure, no database)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  cairoDateTime, changeBlocker, chatBlocker, newMessageEmail, coverEndedLines, coverStartedLines, isActive, previewOf, publicMessage, readOnlyReason, sideOf,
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

  it('newMessageEmail: who and when in Cairo time, no message text', () => {
    assert.equal(cairoDateTime('2026-12-09T16:57:00Z'), 'Wednesday 9 December 2026 at 6:57 PM');
    assert.equal(cairoDateTime('2026-07-01T07:05:00Z'), 'Wednesday 1 July 2026 at 10:05 AM', 'summer time in Cairo');
    const toAdvisor = newMessageEmail({ recipient: { fullName: 'Dr. <Chat>' }, sender: { fullName: 'Student One', role: 'student', studentId: '58-8001' }, at: '2026-12-09T16:57:00Z' });
    assert.equal(toAdvisor.subject, 'New message from Student One');
    assert.match(toAdvisor.text, /Dear Dr\. <Chat>,/);
    assert.match(toAdvisor.text, /from your student Student One \(58-8001\) on Wednesday 9 December 2026 at 6:57 PM\./);
    assert.match(toAdvisor.html, /Dr\. &lt;Chat&gt;/, 'names are escaped in the HTML');
    const toStudent = newMessageEmail({ recipient: { fullName: 'Student One' }, sender: { fullName: 'Dr. Chat', role: 'advisor' }, at: new Date() });
    assert.match(toStudent.text, /from your advisor Dr\. Chat on/);
  });

  it('readOnlyReason: worded for the side reading it', () => {
    assert.match(readOnlyReason('student'), /no longer your advisor/);
    assert.match(readOnlyReason('advisor'), /no longer your advisee/);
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

  it('previewOf: one line, cut at 80 characters', () => {
    assert.equal(previewOf('a\n  b'), 'a b');
    assert.equal(previewOf('x'.repeat(100)).length, 80);
  });

  it('a system line is nobody\'s message', () => {
    const shown = publicMessage({ _id: 'm3', system: true, body: 'X is your temporary advisor' }, 's1');
    assert.equal(shown.system, true);
    assert.equal(shown.mine, false);
    assert.equal(shown.senderId, null);
  });

  it('cover lines: who covers, for whom, until when', () => {
    const start = coverStartedLines({ cover: 'Dr. B', advisor: 'Dr. A' }, new Date('2099-03-05T12:00:00Z'));
    assert.equal(start.coverChat, 'Dr. B is your temporary advisor while Dr. A is on sick leave (expected back 5 March 2099). You can message Dr. B here.');
    assert.match(start.advisorChat, /Dr\. A is on sick leave, so this chat is read-only/);
    assert.doesNotMatch(coverStartedLines({ cover: 'Dr. B', advisor: 'Dr. A' }).coverChat, /expected back/);
    assert.match(coverEndedLines({ cover: 'Dr. B', advisor: 'Dr. A' }).coverChat, /Dr\. A is back as your advisor/);
  });
});
