// Req 28: which slots a new template group is offered, as a pure rule (no database)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { takenByTemplate } from '../src/modules/schedules/schedules.rules.js';

describe('takenByTemplate: what a new group of a major and semester is not offered', () => {
  const scope = { major: 'CSEN', semester: 5 };

  it('a lecture in another lecture group of the same major and semester is taken', () => {
    assert.equal(takenByTemplate([{ kind: 'lecture', major: 'CSEN', semester: 5 }], scope), true);
  });

  it('a lecture another major shares is still free (majors share lectures)', () => {
    assert.equal(takenByTemplate([{ kind: 'lecture', major: 'DMET', semester: 5 }], scope), false);
  });

  it('a tutorial or lab in any tutorial group is taken', () => {
    assert.equal(takenByTemplate([{ kind: 'tutorial', major: 'CSEN', semester: 5 }], scope), true);
  });

  it('an unused slot is free', () => {
    assert.equal(takenByTemplate([], scope), false);
  });
});
