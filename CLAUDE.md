# CLAUDE.md

1. This repository has 100+ files and continues to grow. Never scan the entire codebase at once. Only read or modify files directly tied to the current task.
2. Always search for specific keywords or file names first before opening files.
3. Ask for my approval before modifying, creating, or deleting more than 3 files at once.
4. When creating, updating, or deleting a file, always state the exact file path, file name, and a 1-sentence reason for the change.
5. For every change, briefly summarize what the code did before, what it does now, and why—using plain English and one short everyday simple analogy so I can easily understand it.
6. Keep all explanations concise (under 5 bullet points) and avoid pasting full files in chat so we save context and usage limits.
7. Also ask for clarity if there is anything you need more clarifications from me DO NOT MAKE ASSUMPTIONS
8. Every code file (UI or API, .ts / .tsx) follows the file-header format below, so anyone can understand it quickly. Use very easy, simple language. Apply it to every new file, and to an existing file whenever you edit it. Reference example: `src/api/client.ts`.

   **a. Heading:** one line saying what the file is for, between `=====` lines.
   **b. Flow links:** a numbered list, in the order things happen from start to end. Each step is `{@link name}` plus a short plain-English description, so Ctrl+Click jumps to that code. A `-----` line goes under the sub-heading.
   **c. Separator:** a `CODE STARTS HERE` banner between the header and the first `import`.
   **d. Sections:** group the code with `// #region <name>` … `// #endregion`.
   **e. Comments in the code:** one short line above each function, component, type or constant. No long explanations and no comments inside function bodies unless something is truly not obvious.

   Template:
   ```ts
   /**
    * ==========================================================================================
    *  <FILE NAME IN CAPS>: <what this file is for, in one simple sentence>
    * ==========================================================================================
    *
    * How it works, start to end (Ctrl+Click a name to jump to its code):
    * ------------------------------------------------------------------------
    *   1. {@link firstThing}: <what happens first>
    *   2. {@link nextThing}: <what happens next>
    *   3. {@link lastThing}: <what happens at the end>
    */

   // ==========================================================================================
   //  CODE STARTS HERE
   // ==========================================================================================

   import ...

   // #region <Section name>

   /** <One short line: what this does.> */
   function firstThing() { ... }

   // #endregion
   ```
9. When a feature switches to the real API (`/api/v1/...`), remove the sample data and the demo-backend code it replaces (`src/mock/server.ts`, `src/mock/seed.ts`, in-page sample data, `DEMO_CREDENTIALS.txt`), so nothing fake is left for that feature. Features with no real API yet keep their sample data until the backend builds them.
10. If you need more details about any table inside the database, ask me and give me the exact query to run, so I can paste back the data. Current tables: `docs/DATABASE_TABLES.md`. The database belongs to the backend: give read-only queries (`SELECT`) by default, and any change (`DELETE`, `UPDATE`, `INSERT`, `DROP`) only when I ask, wrapped in a transaction (`BEGIN` … `COMMIT`/`ROLLBACK`).
11. Every UI you build or change must handle every scenario: large data (100+ items: cap previews with "View all", paginate, search, filter), small screens (wrap, stack, scroll sideways), large screens, loading (placeholders, never a false "nothing here" while loading), empty and error states.
12. After creating or integrating any API, test it yourself against the real backend before saying it is done, then tell me the results (what passed and what failed) and the exact steps so I can test it myself too. It is only done after my own test passes. If you need anything to test (accounts, passwords, ids, data), ask me before testing. Anything I already gave you, including in earlier chats, you may use without asking again. Never share or commit test credentials or tokens.
