---
name: experience-review
description: "Review a UI change in the running app: walk the screens a diff touches at the run contract's widths against a UX baseline, with screenshots. Use in the before-PR checkpoint when a diff touches a UI, or when the user asks for a UX or UI review."
---

The **Experience** review of the before-PR checkpoint: does the running app look and behave right on the screens a diff touches? A code review reads the diff; this one looks at the product, so it catches what only the screen shows: two New buttons, a filter with both options lit, an empty state that contradicts the list beside it.

## 1. Pin the diff

The fixed point is the one you were given; with none, it's the default branch (`origin/HEAD`). Capture `git diff <fixed-point>...HEAD` (three-dot, against the merge-base) and `git log <fixed-point>..HEAD --oneline`, and confirm the fixed point resolves.

Read `run.ui` in the project's manifest, `factory.yaml`: the widths the UI is reviewed at. When it's empty the project has no UI: report "nothing to review: no UI" and stop. Otherwise check the diff touches user-facing UI (components, views, routes, styles, templates, or UI text); when it doesn't, report "nothing to review: the diff touches no UI" and stop.

Then check a browser you can drive and screenshot is available, such as the `agent-browser` CLI (`npm i -g agent-browser && agent-browser install`). When none is, report "could not run: no browser to drive; install one, such as agent-browser: `npm i -g agent-browser && agent-browser install`" and stop.

## 2. Take the spec's path

The spec's path is passed in by whoever runs the checkpoint. It's optional: it says what the UI should do, and without it the review judges against the UX baseline alone.

## 3. Hand the review to a fresh context

The reviewer starts from only the diff command, the commit list, the spec's path when given, and [`REVIEW.md`](REVIEW.md): a sub-agent where the agent has them, otherwise `factory review experience-review`, with the spec's path after it when given, which runs it in a fresh headless session. Start the sub-agent as the `reviewer` agent where your agent supports agent types: it reads and runs, and can't edit. A session that `factory review` started is already that fresh context: follow `REVIEW.md` there.

Give the reviewer this brief, with the inputs filled in: "Review the UI change in `git diff <fixed-point>...HEAD` (commits: `git log <fixed-point>..HEAD --oneline`) by following `REVIEW.md` in the `experience-review` skill's folder. The spec is `<spec-path>`. Return its report and nothing else."

Done when the reviewer's report is back.

## 4. Report

Present the report under an `## Experience` heading, beside the other reviews' headings rather than merged into them. The reviewer loads each state the touched screens need by name with `run.seed <state>`, `empty` included. A seed that lacks a state the diff adds is a hard finding; any other state it lacks is a gap. End with one line: **fail** when there's any hard finding, else **pass**, with the counts of hard findings and judgement calls, and the worst one. List the screenshot paths for whoever writes the PR; its evidence describes in words what the review saw.
