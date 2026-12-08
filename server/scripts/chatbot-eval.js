// `npm run chatbot:eval -- --normal=<gucEmail> --advising=<gucEmail> [--only=<regex>]`: asks the REAL model the
// questions in chatbot-eval.questions.json, as one normal and one advising student, and prints each
// answer with the tools it used and the pages it linked. Checks what each question expects (tools
// called, links present or absent, words, whether the guardrails refuse it) and exits with 1 when a
// check fails. Lists every answer a guardrail gave instead of the model.
//
// It costs money (one or more model calls per question), so it is run by hand, never by npm test.
// Point MONGO_URI at a local or throwaway database with seeded students: answering reads the
// students' data, and the payment tool brings newly approved requests in as bills, exactly as the
// Payment requests page does. Nothing is saved to the conversations.
import 'dotenv/config';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import User from '../src/modules/users/user.model.js';
import { answerQuestion } from '../src/modules/chatbot/chatbot.service.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = Object.fromEntries(
  process.argv
    .slice(2)
    .map((arg) => /^--([^=]+)=(.*)$/.exec(arg))
    .filter(Boolean)
    .map(([, key, value]) => [key, value])
);

async function findStudent(email, studentType) {
  if (!email) return null;
  const user = await User.findOne({ gucEmail: email.toLowerCase(), role: 'student' }).lean();
  if (!user) throw new Error(`No student with the email ${email}`);
  if (user.studentType !== studentType) throw new Error(`${email} is a ${user.studentType} student, not ${studentType}`);
  return { id: String(user._id), name: user.fullName, email: user.gucEmail, role: 'student' };
}

function check(question, result) {
  const failures = [];
  for (const name of question.expectTools ?? []) {
    if (!result.toolCalls.includes(name)) failures.push(`did not call ${name}`);
  }
  const linked = result.links.map((link) => link.to);
  for (const to of question.expectLinks ?? []) {
    if (!linked.includes(to)) failures.push(`did not link ${to}`);
  }
  for (const to of question.forbidLinks ?? []) {
    if (linked.includes(to)) failures.push(`linked ${to}, which this student can't use`);
  }
  for (const pattern of question.forbidText ?? []) {
    if (new RegExp(pattern, 'i').test(result.reply)) failures.push(`the answer says "${pattern}"`);
  }
  for (const pattern of question.expectText ?? []) {
    if (!new RegExp(pattern, 'i').test(result.reply)) failures.push(`the answer doesn't say "${pattern}"`);
  }
  if (question.blocked === true && !result.guardrail) failures.push('the guardrails did not refuse it');
  if (question.blocked === false && result.guardrail) failures.push(`the ${result.guardrail} guardrail refused it`);
  return failures;
}

async function main() {
  if (!args.normal && !args.advising) {
    console.error('Usage: npm run chatbot:eval -- --normal=<student email> --advising=<student email>');
    process.exit(1);
  }
  const all = JSON.parse(await readFile(path.join(here, 'chatbot-eval.questions.json'), 'utf8')).questions;
  // --only=<regular expression>: ask only the questions it matches (to re-check a few, cheaply)
  const only = args.only ? new RegExp(args.only, 'i') : null;
  const questions = only ? all.filter((question) => only.test(question.question)) : all;

  await connectDB();
  console.log(`Database: ${mongoose.connection.name} · model: ${process.env.CHATBOT_MODEL}\n`);
  const students = {
    normal: await findStudent(args.normal, 'normal'),
    advising: await findStudent(args.advising, 'advising'),
  };

  let failed = 0;
  let asked = 0;
  const refused = [];
  for (const question of questions) {
    const askers = question.as === 'both' ? ['normal', 'advising'] : [question.as];
    for (const as of askers) {
      const user = students[as];
      if (!user) continue;
      asked += 1;
      const started = Date.now();
      try {
        const result = await answerQuestion(user, { message: question.question, pagePath: question.pagePath });
        const failures = check(question, result);
        if (failures.length) failed += 1;
        console.log(`${failures.length ? '✗' : '✓'} [${as}] ${question.question}  (${Date.now() - started} ms)`);
        const guard = result.guardrail ? ` · refused by the ${result.guardrail} guardrail` : '';
        if (result.guardrail) refused.push(`[${as}] ${question.question}`);
        console.log(`  tools: ${result.toolCalls.join(', ') || 'none'} · links: ${result.links.map((l) => l.to).join(', ') || 'none'}${guard}`);
        failures.forEach((failure) => console.log(`  ! ${failure}`));
        console.log(`  ${result.reply.replace(/\n/g, '\n  ')}\n`);
      } catch (err) {
        failed += 1;
        console.log(`✗ [${as}] ${question.question}\n  ! ${err.status ?? ''} ${err.message}\n`);
      }
    }
  }

  console.log(`Refused by a guardrail (${refused.length}):${refused.map((line) => `\n  ${line}`).join('') || ' none'}\n`);
  console.log(`${asked - failed} of ${asked} answers passed their checks.`);
  await mongoose.disconnect();
  process.exit(failed ? 1 : 0);
}

main().catch(async (err) => {
  console.error(err);
  await mongoose.disconnect();
  process.exit(1);
});
