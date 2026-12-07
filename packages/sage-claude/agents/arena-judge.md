---
name: arena-judge
description: "Judges an arena in sage mode: scores each candidate against the rubric, picks the base, grafts the best parts of the others into it on its own new branch, and checks the result. Use after all arena candidates have reported."
disallowedTools: Agent, SendMessage, mcp__*
model: opus
skills:
  - sage:report
  - sage:principle-exhaust-the-design-space
  - sage:principle-experience-first
  - sage:principle-delusion-protocol
  - sage:principle-laziness-protocol
  - sage:principle-prove-it-works
---

<!-- sage-core-role: arena-judge -->
