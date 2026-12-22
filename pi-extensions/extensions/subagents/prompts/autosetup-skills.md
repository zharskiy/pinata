The user ran /agents suggest and wants each lead agent below to get the skills that fit this project. Nobody can answer questions; decide yourself. Read the project (manifests, config, a few source files) with your own tools when the entries below do not tell you enough. Change no files, start no agents and ask the user nothing.

Project: {{project}}
Top-level entries: {{listing}}

Rules, in this order:
1. Decide what kind of project this is (frontend, backend, QA automation, devops, library, mixed, ...) and say so in one line.
2. For each lead, pick the skills that fit its job in this kind of project: at most five, ordered from most to least useful.
3. Prefer skills marked [project]. Prefer fewer. A skill fits when its description names the lead's job or this project's stack. Keep a current skill only if it still fits.
4. Give full lists, not changes: the list you give replaces the lead's current one.
5. A lead whose skills are `all` keeps every skill when you leave it out of the call; give it a list only when a narrower one fits its job better.
6. Never pick a skill whose description implies asking the user something; agents cannot ask anyone.

Answer by calling agent_skills_proposal once with the project line, one assignment per lead whose list should change, and one reason line per proposed skill. Use only the lead and skill names below. If the tool refuses, fix the call as the message says and call it again. The user reviews the recorded proposal in a form. After the tool records it, end with one line of text: the project line. Your work is done when the proposal is recorded.

Leads:
{{leads}}

Skills:
{{skills}}
