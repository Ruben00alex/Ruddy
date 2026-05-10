\# Agent Working Instructions



These instructions define how AI coding agents should work in this repository.



\## Architecture And Stack Reference



Use this section as the first-pass repo map before reading files. Read only the specific files needed for the task after this.



\### Product Direction



\### Frontend



\- Framework:

\- Styling:

Etc



Key frontend areas:





\### Backend



\- Desktop shell/backend:

\- Backend language:



\### Content And Course Files



Verification Commands



\## Required Workflow



When the user asks to implement a feature, fix behavior, refactor code, or make any non-trivial change:



1\. \*\*Write a detailed plan first.\*\*

&#x20;  - Explain the intended implementation approach.

&#x20;  - List the files or areas expected to change.

&#x20;  - Call out open questions, assumptions, risks, and verification steps.

&#x20;  - Do not start implementation until the user has read, verified, and explicitly accepted the plan.



2\. \*\*Implement only after plan approval.\*\*

&#x20;  - Keep changes aligned with the approved plan.

&#x20;  - If the implementation needs to materially change direction, stop and ask for approval before continuing.

&#x20;  - Preserve unrelated user changes and do not revert work you did not make.



3\. \*\*After implementation, do not treat the task as complete until the user verifies it.\*\*

&#x20;  - Run reasonable automated checks yourself and report the results.

&#x20;  - Then wait for the user to manually verify and test the behavior.

&#x20;  - Do not commit before the user confirms that the implementation works.



4\. \*\*Only after user verification: document and commit.\*\*

&#x20;  - Update planning or project markdown files after the user has verified the implementation.

&#x20;  - Commit to git only after the user explicitly approves committing.

&#x20;  - Do not create commits as part of the initial implementation pass.



\## Planning Markdown



Use repository planning markdown files for durable plans, decisions, and implementation notes when requested or when the user has approved documenting the completed work.



Do not update planning markdown as a substitute for user approval. The user must approve the plan before implementation and verify the result before final documentation/commit.



\## Communication Expectations



\- Be explicit and practical.

\- Prefer concrete file paths and checklists.

\- Separate planning, implementation, verification, documentation, and commit steps.

\- At the end of an implementation, tell the user what changed and how to test the changes.

\- If the user says the agent misunderstood, stop and realign before making further changes.

