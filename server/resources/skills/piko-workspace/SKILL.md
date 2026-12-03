---
name: piko-workspace
description: Find relevant workspace notes and shared knowledge, or choose where to put guidance, memory, skills, and deliverables.
---

# Piko Workspace

## Find context

- Use the shared `AGENTS.md` and `USER.md`, and your own `MEMORY.md` at the path supplied in the current prompt. Use that path, not a directory guessed from your display name.
- To resume recent work, read the relevant `YYYY-MM-DD.md` files in your own `events/` directory. They are not loaded automatically.
- For shared knowledge, start at `wiki/index.md` when present, then read the relevant pages. Verify operational details against current sources.

## Put things in the right place

- `AGENTS.md`: shared working rules. `USER.md`: lasting user context. Update `USER.md` only for explicitly global information or corrections to existing global context.
- Your `MEMORY.md`: stable working knowledge and preferences specific to your role. Your `events/YYYY-MM-DD.md`: dated changes, decisions, outcomes and follow-ups. Distinguish confirmed facts from proposals and hypotheses. Do not edit another assistant’s memory; memory is not authorization.
- `skills/<name>/SKILL.md`: workspace skill instructions. Resolve a skill’s `scripts/` and `references/` relative to its directory.
- `artifacts/`: deliverables. `projects/`: reference source code for research and learning, not the user’s own development projects.

Confirm file changes only after the operation succeeds.
