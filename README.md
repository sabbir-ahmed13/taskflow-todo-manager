# TaskFlow — To-Do Manager

**▶ Live demo:** https://sabbir-ahmed13.github.io/taskflow-todo-manager/

A premium, responsive To-Do Manager web app built with plain **HTML, CSS and JavaScript**.
No frameworks, no build step, no dependencies.

## Run it

**Option 1 — just open it (easiest)**
Double-click `index.html`, or open it in any modern browser. Everything works offline.

**Option 2 — local server (recommended for development)**
```bash
# from this folder
python3 -m http.server 8000
# then visit http://localhost:8000
```
or
```bash
npx serve .
```

## Features

- Add, edit and delete tasks (delete includes an **Undo** toast)
- Mark tasks completed / pending with one click
- Priorities: **High / Medium / Low** with colour badges and sidebar views
- Optional notes and due dates, with **Overdue** / **Due today** / **Due tomorrow** labels
- Live **search** (press `/` to jump to it) across titles and notes
- Filtering by status (All / Pending / Completed) and by priority
- Sorting: newest, oldest, priority, due date, title A–Z
- Statistics dashboard: total, completed, pending, high-priority open, plus an overall progress bar
- **Clear completed** in one click
- **Dark / light mode** toggle — respects your OS preference on first visit
- Everything persists in **LocalStorage**, so tasks and theme survive a refresh
- Input validation with inline errors (empty title, length limits)
- Fully responsive (sidebar collapses on mobile), keyboard friendly (`/`, `Esc`), ARIA labels
- XSS-safe: task text is rendered with `textContent`, never injected as HTML
- Corrupted saved data is detected and discarded instead of crashing the app

## Project structure

```
todo-manager/
├── index.html   # markup: sidebar, stats, add form, task list, edit dialog, toast
├── styles.css   # design system: CSS variables, light/dark themes, responsive layout
├── app.js       # state, LocalStorage, rendering, validation, all event handling
└── README.md    # this file
```

## How it works

- `state` in `app.js` is the single source of truth; `render()` derives the
  statistics, sidebar counts, progress and visible list from it after every change.
- Tasks are stored as JSON under the LocalStorage key `taskflow.tasks.v1`
  (theme: `taskflow.theme.v1`). On the very first visit, three sample tasks are
  seeded so the dashboard isn't empty — delete them anytime; they won't come back.
- One delegated click listener handles complete/edit/delete for every task,
  including tasks added later.

## Browser support

Any modern browser (Chrome, Edge, Firefox, Safari). Uses `crypto.randomUUID`
when available with a fallback ID generator.
