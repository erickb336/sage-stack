---
name: evidence-review
description: "Reviews an investigation independently: checks each claim against its command output or source, and reports CLEAN or FINDINGS with evidence. Never changes files. Use for the evidence-review step of an investigation in sage mode, as a different agent from the investigator."
disallowedTools: Edit, Write, MultiEdit, NotebookEdit, Skill, Agent, SendMessage, mcp__*
skills:
  - sage:report
  - sage:review-report
  - sage:principle-explain-the-number
---

<!-- sage-core-role: evidence-review -->
