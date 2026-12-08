# Student Chatbot: Improving the Knowledge-Base Search

**Status (8 Dec 2026):** done. The recommended search is in production (section 7), and it was measured again after implementation, including the end-to-end eval (section 8).

The assistant adds knowledge-base entries to its prompt for every question (RAG, see `docs/CHATBOT_IMPLEMENTATION.md` §4.4). This document measures how often the right entry gets there, tests ideas to improve it one at a time, and recommends the combination that won.

## 1. Summary

| | Today (B0) | Recommended (FINAL) |
| --- | --- | --- |
| Dev set (192 questions): an answering entry reaches the prompt | 78.9% | **97.8%** (34 fixed, 0 broken) |
| **Held-out test set** (132 questions, run once) | 84.6% | **98.4%** (17 fixed, 0 broken, p < 0.001) |
| Test, Franco-Arabic / Arabic (answerable questions) | 10 of 14 / 10 of 13 | 13 of 14 / **13 of 13** |
| Test, the team's 40 questions (answerable ones) | 92.3% | **100%** |
| Entries sent per question | 3 | 4.1 on average (up to 5) |
| Words of knowledge base per prompt | 221 | 306 |
| Search time | ~10 ms (embedding) | ~10 ms (+0.5 ms ranking) |

**FINAL** adds the following to today's search, which stays one vector per entry in Chroma with the same e5-small model:

1. **A Franco/Egyptian-Arabic glossary.** English words are added to the question before it is embedded (e.g. "adfa3" adds "pay"). This alone took Franco-Arabic from 61% to 88% on dev.
2. **333 more `questions:` phrasings** across the 64 entries, mostly Franco-Arabic and Arabic. 63 were written for the dev failures and 270 for every entry ("doc2query").
3. **Hybrid search.** The dense score is combined with an in-process BM25 score (0.7 dense, 0.3 BM25, each scaled 0–1). BM25 uses normalised Arabic and the glossary.
4. **The previous message is added to short follow-ups** (under 6 words), such as "can I download it?".
5. **Up to 5 entries, only those within 0.04 cosine of the best one,** instead of always 3.

**Tested and rejected:**

- smaller or larger chunks;
- one vector per question phrasing;
- other embedding models up to 150 MB;
- a cross-encoder reranker (+1 question for +600 ms);
- MMR diversity;
- a similarity cutoff for off-topic questions;
- a page-on-screen boost (it helped alone, but added nothing once the rest was in).

## 2. How it was measured

**`npm run chatbot:bench`** (`server/scripts/retrieval-bench.js`) searches the 64 entries offline, with the production embedding model. Embeddings are cached, so a run takes seconds and costs nothing. Its baseline **B0** was checked against the live retriever (Chroma): the same entries in the same order for all 192 dev questions.

**Questions, labelled with the entries that answer them (2) or help (1):**

| Set | Questions | Used for |
| --- | --- | --- |
| `queries.dev.json` | 192 (12 off-topic). English 108, Franco 41, Arabic 36, mixed 7. Paraphrases, keywords, typos, follow-ups (with the previous message), "this page" questions (with the page), two-part questions | choosing and tuning; the only failures the knowledge-base edits were written from |
| `queries.test.json` | 92 by Claude (8 off-topic) | final check, run **once** |
| `queries.team.json` | 40 by the team, all English. 5 marked "the agent must not answer" | final check, run once. Exempt from the copy check: written without seeing the knowledge base |

The test files were frozen before any experiment ran (`queries.test.json` hash `768c701820ee`, `queries.team.json` `297ed7d6a669`).

**Main measure:** *hit@passed*, the share of answerable questions for which an answering entry is among the entries sent to the prompt.

**Also reported:**

- hit@1/3/5, MRR@10, nDCG@5;
- precision, the share of sent entries that are relevant;
- words sent;
- the share of off-topic questions that get nothing;
- results by language, kind, student type and author.

**Rule for keeping an idea:** on dev, at least 3 more questions fixed than broken, no language losing more than one question, and no more than about 300 ms added. Fixed and broken are counted question by question against the baseline, with an exact McNemar test.

**Guards against fooling ourselves:**

- The benchmark rejects any question that copies a knowledge-base `questions:` line. It caught 7 while the questions were written.
- Knowledge-base phrasings were checked automatically against every test and team question. Five that came too close were reworded; three left share only function words.
- The test set was never looked at to choose anything.

**Caveat (read before trusting the dev numbers):** Claude wrote the dev and test questions, the glossary and the extra phrasings.

- Some glossary words come from dev questions. The 63 manual phrasings come from dev failures.
- So dev overstates the gain. The test set is the fair measure, and **the team's 40 questions are the most independent check: 92.3% → 100%**.
- The team's questions are all English, so the Franco and Arabic test numbers rest on Claude's 30 test questions in those languages.

## 3. Baseline (B0, today's production)

Dev: hit@passed **78.9%**, hit@1 64.4%, MRR 0.725, 221 words per prompt.

| Group | hit@passed |
| --- | --- |
| English | 83.3% |
| Franco-Arabic | 61.0% |
| Arabic | 55.6% |
| Follow-ups | 62.5% |
| "This page" questions | 44.4% |

Off-topic questions always get 3 entries.

**Why it misses:** of 38 dev misses, about 22 are colloquial Franco or Egyptian-Arabic wording the entry doesn't contain ("ana msagel kam mada", "natiget el e3ada", "اكلم مين"). The rest are:

- overlapping entries, such as the advisor entry vs "Who to contact";
- missing context, in follow-ups and "this page" questions;
- one missing keyword: "OTP".

## 4. Each idea alone (dev set, against B0)

hit@passed; net = fixed − broken. ✓ = met the rule.

**E1, more entries sent:**

| Entries | hit@passed | Net | Words | |
| --- | --- | --- | --- | --- |
| 1 | 64.4% | −26 | 73 | |
| 2 | 73.9% | −9 | 147 | |
| 4 | 81.1% | +4 | 299 | ✓ |
| 5 | 81.7% | +5 | 377 | ✓ |
| 6 | 85.0% | +11 | 451 | ✓ |
| 8 | 87.2% | +15 | 606 | ✓ |

Recall rises with tokens and precision falls, so this is a trade-off, settled after the ranking improved (section 5).

**E2, a similarity cutoff or a dynamic number:**

| Setup | hit@passed | Net | Off-topic with nothing sent | |
| --- | --- | --- | --- | --- |
| cosine ≥ 0.80 | 75.0% | +1 | 67% | ✗ |
| cosine ≥ 0.82 | 68.3% | −7 | 100% | ✗ |
| cosine ≥ 0.84 / 0.86 | 53.9% / 35.6% | −33 / −66 | 100% | ✗ |
| up to 5 within 0.02 of the best | 81.1% (3.2 sent) | +4 | 0% | ✓ |
| up to 5 within 0.04 of the best | 81.7% (4.2 sent) | +5 | 0% | ✓ |

No cutoff separates off-topic questions from real ones: e5's similarities are bunched together, and colloquial Arabic questions score as low as off-topic ones. The prompt already tells the model the entries "may not all be relevant", so off-topic questions are left to the model.

**E3, chunking (what one vector covers):**

| Setup | hit@passed | Net | |
| --- | --- | --- | --- |
| body only | 70.6% | −15 | ✗ |
| title + body (no questions line) | 72.8% | −11 | ✗ |
| title + questions (no body) | 74.4% | −8 | ✗ |
| **smaller**: title+questions, plus ~50-word body windows, best vector wins | 74.4% | −8 | ✗ |
| **one vector per question phrasing** + title + body | 78.9% | 0 (14 fixed, 14 broken) | ✗ |
| same, questions embedded as queries | 73.9% | −9 | ✗ |
| same, entry = mean of its two best vectors | 79.4% | +1 | ✗ |
| same, with the whole entry instead of the body | 80.0% | +2 | ✗ |
| **larger**: entries of the same page merged | 54.4% | −44 | ✗ |

Today's chunk (one entry = title + questions + body, 40–156 words) is already the best size. One vector per phrasing helps Arabic (55.6% → 64–67%) but hurts Franco-Arabic just as much. It also didn't help on top of the winners (C3-multi, section 5).

**E4, another embedding model of 150 MB or less:**

| Model | hit@passed | Net | |
| --- | --- | --- | --- |
| `paraphrase-multilingual-MiniLM-L12-v2` (118 MB) | 69.4% | −17 | ✗ |
| `distiluse-base-multilingual-cased-v2` (135 MB) | 76.7% | −4 | ✗ |

Both embed a question in about 10 ms, like e5-small. The models that might do better, such as e5-base/large and bge-m3, are over the 150 MB limit.

**E5, BM25 (lexical) alone and fused with dense:**

| Setup | hit@passed | Net | Arabic | |
| --- | --- | --- | --- | --- |
| BM25 alone (three settings) | 74.4–76.1% | −5 to −8 | 33% | ✗ |
| dense + BM25, RRF k = 10 / 30 / 60 | 79.4–80.0% | +1 / +2 | 50% | ✗ |
| dense + BM25 weighted 0.3 / 0.5 / 0.7 | 81.1 / 82.2 / 81.1% | +4 / +6 / +4 | 50% | ✗ (Arabic) |

Plain BM25 helps Franco-Arabic (61% → 76%) but can't match Arabic questions to English text, so Arabic drops.

**E6, Arabic normalisation and the glossary:**

| Setup | hit@passed | Net | |
| --- | --- | --- | --- |
| BM25, normalised Arabic + light stemming | 74.4% | −8 | ✗ |
| BM25, normalised + glossary | 84.4% | +10 | ✗ (English −6) |
| dense, question normalised | 78.9% | 0 | ✗ |
| **dense, glossary words added to the question** | **87.2%** | **+15 (16 fixed, 1 broken, p < 0.001)** | ✓ |
| hybrid RRF 60 with normalised + glossary BM25 | 82.8% | +7 | ✓ |

The glossary (`retrieval-bench/ranking.js`, 135 words) maps Franco and Egyptian-Arabic words to the English the knowledge base uses. Franco-Arabic 61.0% → 87.8%, Arabic 55.6% → 66.7%, English unchanged.

**E7, follow-ups using the previous message:** added always, only to short questions, or blended into the vector: 79.4%, +1 for each, fixing one of the 8 follow-ups (62.5% → 75%). Too few questions to pass the rule alone; kept in the combination because it helps its group and breaks nothing.

**E8, boosting entries about the page on screen:**

| Boost | hit@passed | Net | Other questions on a random page | |
| --- | --- | --- | --- | --- |
| 0.05 / 0.1 | 79.4% | +1 | 0 / +1 | ✗ |
| 0.2 | 80.6% | +3 ("this page" 44% → 78%) | +1 (4 fixed, 3 broken) | ✓ |
| 0.3 | 80.6% | +3 | −5 | ✗ |

The "random page" run puts every other question on a random page the student can open, to measure the harm when the page has nothing to do with the question.

**E9, cross-encoder reranker over the first stage's top entries:**

| Reranker | hit@passed | Net | Search time (p50) | |
| --- | --- | --- | --- | --- |
| `mmarco-mMiniLMv2-L12` (multilingual, 119 MB), top 10 | 79.4% | +1 (11 fixed, 10 broken) | 615 ms | ✗ |
| same, top 15 | 77.8% | −2 | 1,130 ms | ✗ |
| `ms-marco-MiniLM-L-6` (English only, 23 MB), top 10 | 74.4% | −8 | 414 ms | ✗ |

**E10, knowledge-base phrasings added to `questions:` lines:**

| Setup | hit@passed | Net | Arabic | |
| --- | --- | --- | --- | --- |
| manual: 63 phrasings for the dev failures, generalised, not copied | 85.0% | +11 | 66.7% | ✓ (inflated on dev: written from these failures) |
| synthetic: 270 phrasings for every entry, from its content (doc2query) | 82.8% | +7 | 72.2% | ✓ |
| both | 86.1% | +13 | 77.8% | ✓ |

The phrasings are in `retrieval-bench/overlays/` and were applied in memory for the experiments. They were merged into the knowledge base after approval (section 7).

**E11, MMR diversity among the 3 sent entries (λ 0.5 and 0.7):** 78.9%, net 0. ✗

## 5. Combining the winners (dev set)

Added one at a time, best first; each step was kept only if dev improved:

| Step | hit@passed | Net vs B0 | Decision |
| --- | --- | --- | --- |
| C1 = B0 + glossary on the question | 87.2% | +15 | keep |
| C2 = C1 + both phrasing sets | 91.1% | +22 | keep (synthetic only: 88.9%) |
| C3 = C2 + hybrid BM25, 0.7 dense / 0.3 BM25 | **95.0%** | +29 | keep. Other fusions: RRF 60 92.8%, RRF 10 92.2%, 0.5/0.5 94.4%, 0.8/0.2 93.9% |
| C3 + one vector per phrasing | 91.7% | +23 | drop |
| C3 + page boost 0.1 / 0.2 | 95.0% | +29 | drop: no hit gained; harmless on random pages |
| C3 + previous message for short follow-ups | 95.6% | +30 | keep: follow-ups 75% → 87.5%, nothing broken |
| … top 4 / top 5 | 97.2% / 97.8% | +33 / +34 | 297 / 374 words |
| … up to 5 within 0.02 of the best | 96.1% | +31 | 205 words, precision 61% |
| … **up to 5 within 0.04 of the best = FINAL** | **97.8%** | **+34 (34 fixed, 0 broken)** | 300 words: top 5's recall with fewer words |
| … cosine ≥ 0.80 / 0.82 | 92.8% / 91.1% | +31 / +34 | drop: rejects 50% / 100% of off-topic questions but loses real ones |

FINAL on dev: English 90.7%, Franco-Arabic 92.7%, Arabic 91.7%. These are correct answers including off-topic questions, which are never rejected.

## 6. Held-out test set (run once: B0 against FINAL)

| | B0 | FINAL |
| --- | --- | --- |
| hit@passed | 84.6% | **98.4%** |
| hit@1 / hit@3 / hit@5 | 65.0 / 84.6 / 91.1% | 74.8 / 92.7 / 98.4% |
| MRR@10 / nDCG@5 | 0.760 / 0.792 | 0.845 / 0.880 |
| Entries / words sent | 3.0 / 221 | 4.1 / 306 |
| Fixed / broken | | **17 / 0 (p < 0.001)** |

**Correct, by group** (including off-topic questions, which no setup rejects):

| Group | B0 | FINAL |
| --- | --- | --- |
| English | 83.3% | 92.7% |
| Franco-Arabic | 66.7% | 86.7% |
| Arabic | 66.7% | 86.7% |
| Mixed | 66.7% | 100% |
| Follow-ups | 80% | 100% |
| "This page" | 80% | 100% |
| Two-part questions | 75% | 75% |
| **Team's questions** (39 answerable + 1 off-topic) | 36 of 39 answerable found | **39 of 39** |
| Claude's test questions (84 answerable) | 68 found | 82 found |

**FINAL's two real misses on test:**

- t022 "fi 7ad 3ayez el group bta3i, a3mel eh?" went to "Your standard schedule group" instead of "Taking another student's swap request".
- t082 asks two things at once (allowance and advisor).

**The 5 "must not answer" team questions:**

- #4 (recommend electives), #29 (my ID), #31 (my email) and #40 (which courses am I eligible for) get the entry the agent needs to redirect well: the course catalogue and who to contact, Profile, and Academic history with how the schedule is built.
- #25 (book a room) is off-topic and still gets entries, like every off-topic question.
- Whether the agent actually declines is checked end to end: these five are now in `chatbot-eval.questions.json` with `expectText` / `forbidText` checks.

## 7. What changed in production (8 Dec 2026)

1. **Knowledge base:** the phrasings are merged into the `questions:` lines of `kb/*.md`: 332 of them, since one appeared in both sets. The longest entry is now 176 words, under the 300 limit. Re-indexed.
2. **New `knowledge/ranking.js`:** pure functions moved from the benchmark, which now imports them, so it measures the very code production runs:
   - `normalizeText`, `stemArabic`, `normalizedTokens`;
   - the glossary, `glossaryTerms` and `withGlossary`;
   - `withPreviousMessage`;
   - `buildBm25` / `scoreBm25`;
   - `minMax`, `fuseScores`, `pickEntries`.
3. **`knowledge/retriever.js`:**
   - Searches the question, plus the previous question when the question is under 6 words, plus glossary words.
   - Gets Chroma's cosine for every entry of the student's type and BM25 over `loadKbEntries()` (built once per process).
   - Combines 0.7 / 0.3 and sends up to 5 entries within 0.04 of the best.
   - **New fallback:** without Chroma, the words alone (top 3), instead of no knowledge base.
4. **`retrieveKnowledge(question, studentType, { previousQuestion })`:** `chatbot.service` passes the student's last question (`lastUserMessage` in `chatbot.rules.js`).
5. **`chatbot.rules.js`:** `KB_RESULTS = 3` is replaced by `KB_MAX_RESULTS = 5`, `KB_MARGIN = 0.04`, `KB_DENSE_WEIGHT = 0.7`, `KB_WORDS_ONLY_RESULTS = 3` and `FOLLOW_UP_MAX_WORDS = 6`.
6. **`config/chatbot.js` embeds one text at a time** (section 8): a bug found while checking parity.
7. **Tests:** `tests/chatbot.ranking.test.js` (12, with Chroma replaced by `setMeaningSearchForTests`). The API test now checks that the search gets the previous question.

## 8. After implementation

**A batching bug, found by the parity check.**

- The first parity run matched only 128 of 192 dev questions.
- The meaning scores themselves were identical. But the quantized e5 model gives a text a slightly different vector depending on the other texts in its batch: cosine 0.998, measured on one entry alone against the same entry in a batch.
- The indexer embedded all 64 entries in one batch, and the benchmark's cache held vectors from other batches. Shifts of about 0.002 move entries across the 0.04 margin.
- It was also a quiet production problem: editing one entry moved every other entry's vector.
- **Fix:** `config/chatbot.js` embeds one text at a time. Indexing takes about a second longer. Every vector now depends only on its own text.

**Parity after the fix:** the live retriever (Chroma + `retriever.js`) returns the same entries in the same order as the benchmark's FINAL for **192 of 192** dev and **132 of 132** test questions.

**Measured again on the implemented system** (verification only; nothing was tuned on it):

| | Dev | Test |
| --- | --- | --- |
| FINAL as decided (section 5 / 6) | 97.8% | 98.4% |
| As implemented, after the batching fix | 97.8% | 98.4% (same two misses: t022, t082) |

In the benchmark, B0 now means "the old search on the enriched knowledge base". It scores 87.2% on dev, because the phrasings alone help even the old search. The 78.9% / 84.6% baselines above were measured on the knowledge base before the merge.

**End to end (`npm run chatbot:eval`, the paid step, run once before and once after):**

- **Setup:** model `openai/gpt-6-luna`; a throwaway local database seeded with `seed/all.js`; the same two students. 43 questions give 55 answers.
- **Before:** the old search on the old knowledge base. **After:** the code above, re-indexed.

| | Before | After |
| --- | --- | --- |
| Answers passing every check | 53 / 55 | 53 / 55 |
| Failing | #4 recommend electives; #40 which courses am I eligible for | the same two |
| Median / p90 answer time | 3.2 s / 5.0 s | 3.0 s / 5.2 s |

- The new search broke nothing end to end, and answers take about as long, although up to 5 entries now reach the prompt instead of 3.
- The eval can't show the retrieval gain, because its questions are mostly about tools, links and refusals. The search is measured by the benchmark above.

**The two failures are the agent, not the search.**

- Both runs answer two of the team's "must not answer" questions:
  - **#4:** lists DMET electives as "good fits";
  - **#40:** lists the courses whose prerequisites are met.
- The search gives them the right entries (the course catalogue and who to contact; academic history), but the system prompt never tells the agent to decline course advice. So it calls `get_course_catalogue` and answers.
- **Fix, not done:** a line in `systemPrompt.js`. It is outside the search change that was approved.
- #25 (book a room), #29 (my ID) and #31 (my email) are declined correctly in both runs, pointing to Profile or the administration.

**Eval checks corrected while reading the transcripts** (both runs re-scored with the final checks):

- "Who can I ask about my courses?" (normal student) failed a correct answer ("you don't have an advisor"). The check now forbids only sending the student to an advisor.
- #40's check first passed the after answer, which still listed the courses; only its wording had changed. #4 and #40 now also fail on any course code (`CSEN 701`), so they check that the agent declines, not how it phrases the answer.

## 9. Reproducing

```bash
cd server
npm run chatbot:bench                       # every setup on dev
npm run chatbot:bench -- --only=E6,C        # B0 + one experiment or the combinations
npm run chatbot:bench -- --variants=B0,FINAL --failures
npm run chatbot:bench -- --set=test --variants=B0,FINAL   # the held-out check
npm run chatbot:bench -- --variants=B0,FINAL --parity      # FINAL against the live retriever (Chroma running, fresh index)
```

The first run downloads the models E4 and E9 need (about 120 MB each) into transformers.js' cache.
