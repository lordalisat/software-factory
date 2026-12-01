// The prompts a run's sessions start from. Nobody is at the keyboard in any of them.

import { join } from 'node:path';

/** How a build session starts: `build` for the batch, `how`, which the person agreed to. */
const building = ({ spec, items }, how) => `Run the build skill, ${how}. The person agreed to it, and isn't at the keyboard.

- Spec: ${spec}
- Batch: ${items.join(', ')}`;

/** The prompt a batch's session starts from: build, handed this batch, with no person to ask. */
export const buildPrompt = (batch) => `${building(batch, 'handed this batch')}

Take it through build's steps, and finish with open-pr. Nobody can answer a question: when you need the person, stop, leave your work as it is, and end with a last line "question: " and the question. The batch waits for their answer.
`;

/** The prompt a blocked batch resumes from: build, from where it stopped, with the person's answer to its question. */
export const answerPrompt = (batch, { dir, question, answer }) => `${building(batch, 'resuming this batch where it stopped')}
- It stopped in: ${batch.stopped ?? 'building'}, after ${batch.cycle} before-PR cycle(s)
- Its journal: ${join(dir, 'journal.jsonl')}

Its branch and work are as it left them. Don't redo a step that's done: the journal and the branch show what is. It stopped on this question:

${question}

The person's answer: ${answer}

Go on from there through build's steps, and finish with open-pr. Nobody can answer another question: when you need the person, stop, leave your work as it is, and end with a last line "question: " and the question.
`;

/** The prompt a paused batch's fresh session starts from: build, going on from where its journal says it stopped. */
export const resumePrompt = (batch, finished) => `${building(batch, "handed this batch, going on from where it paused at the agent's usage limit")}
- Stages finished: ${finished.length ? finished.join(', ') : 'none'}
- It paused in: ${batch.pausedIn}
${Object.keys(batch.findings).length ? `- Before-PR results so far: ${Object.entries(batch.findings).map(([commit, f]) => `${commit} ${f.verdict} (${f.file})`).join(', ')}\n` : ''}
The code is as the session left it: its branch, commits and working tree. Don't redo a finished stage: pick up ${batch.pausedIn} where the working tree shows it got to, then take the batch through build's remaining steps, and finish with open-pr. Nobody can answer a question: when you need the person, stop and end with the question.
`;

/** The prompt a babysit pass starts from: one pass over the PR, for its new events, or with the person's answer. */
export const babysitPrompt = (pr, { events = [], question, answer }) => `Run the babysit skill for one pass over ${pr}. The person isn't at the keyboard: make one pass, report, and exit.
${events.length ? `\nWhat's new on it:\n${events.map((e) => `- ${e.what}`).join('\n')}\n` : ''}${question ? `\nAn earlier pass asked the person: ${question}\n\nThe person's answer: ${answer}\n` : ''}
Never force-push: a branch behind its base gets the base merged in. When a comment questions the design, the spec or the scope, or you disagree with it, push nothing in this pass: end with the report, the question under \`asks:\`.
`;

/** The prompt a planning session starts from: the next-batch role, with the run's plan so far counted as built. */
export const planPrompt = (spec, planned) => `Run the pack's next-batch role (\`factory roles\` names its skill) for the spec at ${spec}. You're planning an unattended run: the person approves the whole plan afterwards, and isn't at the keyboard now.
${planned.length ? `\nThe plan already holds these, so count each as resolved, and propose the batch after them:\n${planned.map((item) => `- ${item}`).join('\n')}\n` : ''}
Change nothing: no ticket, status or branch. End with the role's proposal in its return format, with a \`description:\` line, or \`batch: none\` with a \`reason:\` line.
`;
