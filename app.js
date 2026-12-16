/* ============================================================
   TaskFlow — To-Do Manager
   Vanilla JavaScript. No frameworks, no external dependencies.

   Architecture
   ------------
   - state:      single source of truth (tasks + view + search + sort)
   - storage:    LocalStorage persistence with schema validation
   - render():   derives stats, counts and the visible list from state
   - events:     delegated listeners; every control is wired up

   Security: task text is only ever inserted via textContent,
   so user input can never inject markup (XSS-safe by design).
   ============================================================ */
(function () {
  'use strict';

  /* ---------- Constants ---------- */
  var TASKS_KEY = 'taskflow.tasks.v1';
  var THEME_KEY = 'taskflow.theme.v1';
  var SEEDED_KEY = 'taskflow.seeded.v1';
  var MAX_TITLE = 120;
  var MAX_NOTES = 240;
  var PRIORITIES = ['high', 'medium', 'low'];
  var PRIORITY_RANK = { high: 0, medium: 1, low: 2 };
  var VIEW_TITLES = {
    all: 'All tasks', pending: 'Pending tasks', completed: 'Completed tasks',
    high: 'High priority', medium: 'Medium priority', low: 'Low priority'
  };

  /* ---------- DOM ---------- */
  function $(id) { return document.getElementById(id); }
  var els = {
    pageTitle: $('pageTitle'), todayLine: $('todayLine'),
    searchInput: $('searchInput'), clearSearchBtn: $('clearSearchBtn'),
    themeToggle: $('themeToggle'), themeIcon: $('themeIcon'),
    sideNav: $('sideNav'),
    countAll: $('countAll'), countPending: $('countPending'), countCompleted: $('countCompleted'),
    countHigh: $('countHigh'), countMedium: $('countMedium'), countLow: $('countLow'),
    progressPercent: $('progressPercent'), progressFill: $('progressFill'),
    progressBarWrap: $('progressBarWrap'), progressNote: $('progressNote'),
    statTotal: $('statTotal'), statCompleted: $('statCompleted'),
    statPending: $('statPending'), statHighPending: $('statHighPending'),
    addForm: $('addForm'), taskTitle: $('taskTitle'), taskNotes: $('taskNotes'),
    taskPriority: $('taskPriority'), taskDue: $('taskDue'), formError: $('formError'),
    filterChips: $('filterChips'), sortSelect: $('sortSelect'),
    clearCompletedBtn: $('clearCompletedBtn'),
    listMeta: $('listMeta'), taskList: $('taskList'),
    emptyState: $('emptyState'), emptyTitle: $('emptyTitle'),
    emptyText: $('emptyText'), emptyAddBtn: $('emptyAddBtn'),
    editBackdrop: $('editBackdrop'), editForm: $('editForm'),
    editTitle: $('editTitle'), editNotes: $('editNotes'),
    editPriority: $('editPriority'), editDue: $('editDue'), editError: $('editError'),
    editCloseBtn: $('editCloseBtn'), editCancelBtn: $('editCancelBtn'),
    toast: $('toast'), toastText: $('toastText'),
    toastActionBtn: $('toastActionBtn'), toastCloseBtn: $('toastCloseBtn')
  };

  /* ---------- State ---------- */
  var state = {
    tasks: [],
    view: 'all',          // sidebar view: all | pending | completed | high | medium | low
    statusFilter: 'all',  // chips: all | pending | completed
    search: '',
    sort: 'created-desc',
    editingId: null
  };
  var lastDeleted = null; // { task, index } for Undo
  var toastTimer = null;

  /* ---------- Storage ---------- */
  function storageGet(key) {
    try { return window.localStorage.getItem(key); } catch (e) { return null; }
  }
  function storageSet(key, value) {
    try { window.localStorage.setItem(key, value); return true; }
    catch (e) { return false; }
  }

  function isValidTask(t) {
    return t && typeof t === 'object' &&
      typeof t.id === 'string' && t.id.length > 0 &&
      typeof t.title === 'string' && t.title.trim().length > 0 &&
      PRIORITIES.indexOf(t.priority) !== -1 &&
      typeof t.completed === 'boolean' &&
      typeof t.createdAt === 'number';
  }

  function normaliseTask(t) {
    return {
      id: t.id,
      title: t.title.trim().slice(0, MAX_TITLE),
      notes: typeof t.notes === 'string' ? t.notes.trim().slice(0, MAX_NOTES) : '',
      priority: t.priority,
      completed: t.completed,
      dueDate: typeof t.dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(t.dueDate) ? t.dueDate : '',
      createdAt: t.createdAt,
      completedAt: typeof t.completedAt === 'number' ? t.completedAt : null
    };
  }

  function loadTasks() {
    var raw = storageGet(TASKS_KEY);
    if (!raw) return null;
    try {
      var parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      // Drop anything corrupted instead of crashing the whole app.
      return parsed.filter(isValidTask).map(normaliseTask);
    } catch (e) {
      return [];
    }
  }

  function saveTasks() {
    if (!storageSet(TASKS_KEY, JSON.stringify(state.tasks))) {
      showToast('Could not save — browser storage is unavailable or full.');
    }
  }

  function seedTasks() {
    var now = Date.now();
    var day = 24 * 60 * 60 * 1000;
    function iso(offsetDays) {
      var d = new Date(now + offsetDays * day);
      return d.getFullYear() + '-' +
        String(d.getMonth() + 1).padStart(2, '0') + '-' +
        String(d.getDate()).padStart(2, '0');
    }
    return [
      { id: makeId(), title: 'Welcome to TaskFlow 👋', notes: 'This is a sample task. Tick the circle to complete it, or use ✎ to edit and 🗑 to delete.', priority: 'medium', completed: false, dueDate: iso(0), createdAt: now - 1000, completedAt: null },
      { id: makeId(), title: 'Try the search and filters', notes: 'Press / to search. Use the sidebar to filter by status or priority.', priority: 'high', completed: false, dueDate: iso(1), createdAt: now - 2000, completedAt: null },
      { id: makeId(), title: 'Toggle dark mode (top right)', notes: 'Your theme and tasks are saved in LocalStorage and survive a refresh.', priority: 'low', completed: true, dueDate: '', createdAt: now - 3000, completedAt: now - 500 }
    ];
  }

  /* ---------- Helpers ---------- */
  function makeId() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
      return window.crypto.randomUUID();
    }
    return 'task-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }

  function todayISO() {
    var d = new Date();
    return d.getFullYear() + '-' +
      String(d.getMonth() + 1).padStart(2, '0') + '-' +
      String(d.getDate()).padStart(2, '0');
  }

  function formatDue(iso) {
    var parts = iso.split('-').map(Number);
    var date = new Date(parts[0], parts[1] - 1, parts[2]);
    var today = todayISO();
    if (iso === today) return 'Due today';
    var tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate() + 1);
    var tIso = tomorrow.getFullYear() + '-' +
      String(tomorrow.getMonth() + 1).padStart(2, '0') + '-' +
      String(tomorrow.getDate()).padStart(2, '0');
    if (iso === tIso) return 'Due tomorrow';
    return 'Due ' + date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  }

  function validateTitle(raw) {
    var title = (raw || '').trim().replace(/\s+/g, ' ');
    if (!title) return { ok: false, message: 'Please enter a task title first.' };
    if (title.length > MAX_TITLE) {
      return { ok: false, message: 'Title is too long — keep it under ' + MAX_TITLE + ' characters.' };
    }
    return { ok: true, title: title };
  }

  function showError(el, input, message) {
    el.textContent = message;
    el.hidden = false;
    if (input) { input.classList.add('is-invalid'); input.focus(); }
  }
  function clearError(el, input) {
    el.hidden = true;
    el.textContent = '';
    if (input) input.classList.remove('is-invalid');
  }

  function showToast(message, withUndo) {
    els.toastText.textContent = message;
    els.toastActionBtn.hidden = !withUndo;
    els.toast.hidden = false;
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(hideToast, withUndo ? 6000 : 3500);
  }
  function hideToast() {
    els.toast.hidden = true;
    lastDeleted = null;
    window.clearTimeout(toastTimer);
  }

  /* ---------- Derived data ---------- */
  function stats() {
    var s = { total: state.tasks.length, completed: 0, pending: 0, high: 0, medium: 0, low: 0, highPending: 0 };
    state.tasks.forEach(function (t) {
      if (t.completed) s.completed += 1; else s.pending += 1;
      s[t.priority] += 1;
      if (t.priority === 'high' && !t.completed) s.highPending += 1;
    });
    return s;
  }

  function visibleTasks() {
    var query = state.search.trim().toLowerCase();
    var list = state.tasks.filter(function (t) {
      if (state.view === 'pending' && t.completed) return false;
      if (state.view === 'completed' && !t.completed) return false;
      if (PRIORITIES.indexOf(state.view) !== -1 && t.priority !== state.view) return false;
      if (state.statusFilter === 'pending' && t.completed) return false;
      if (state.statusFilter === 'completed' && !t.completed) return false;
      if (query) {
        var haystack = (t.title + ' ' + t.notes).toLowerCase();
        if (haystack.indexOf(query) === -1) return false;
      }
      return true;
    });

    list.sort(function (a, b) {
      switch (state.sort) {
        case 'created-asc': return a.createdAt - b.createdAt;
        case 'priority':
          return (PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]) || (b.createdAt - a.createdAt);
        case 'due': {
          if (!a.dueDate && !b.dueDate) return b.createdAt - a.createdAt;
          if (!a.dueDate) return 1;
          if (!b.dueDate) return -1;
          return a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : 0;
        }
        case 'title': return a.title.localeCompare(b.title);
        case 'created-desc':
        default: return b.createdAt - a.createdAt;
      }
    });
    return list;
  }

  /* ---------- Rendering ---------- */
  function renderStats() {
    var s = stats();
    els.statTotal.textContent = s.total;
    els.statCompleted.textContent = s.completed;
    els.statPending.textContent = s.pending;
    els.statHighPending.textContent = s.highPending;
    els.countAll.textContent = s.total;
    els.countPending.textContent = s.pending;
    els.countCompleted.textContent = s.completed;
    els.countHigh.textContent = s.high;
    els.countMedium.textContent = s.medium;
    els.countLow.textContent = s.low;

    var percent = s.total === 0 ? 0 : Math.round((s.completed / s.total) * 100);
    els.progressPercent.textContent = percent + '%';
    els.progressFill.style.width = percent + '%';
    els.progressBarWrap.setAttribute('aria-valuenow', String(percent));
    els.progressNote.textContent =
      s.total === 0 ? 'No tasks yet — add your first one.' :
      percent === 100 ? 'All done. Excellent work! 🎉' :
      s.completed + ' of ' + s.total + ' tasks completed. Keep going!';

    els.clearCompletedBtn.disabled = s.completed === 0;
    els.pageTitle.textContent = VIEW_TITLES[state.view] || 'All tasks';
  }

  function buildTaskElement(task) {
    var li = document.createElement('li');
    li.className = 'task' + (task.completed ? ' is-completed' : '');
    li.dataset.id = task.id;

    var check = document.createElement('button');
    check.type = 'button';
    check.className = 'task-check';
    check.dataset.action = 'toggle';
    check.textContent = task.completed ? '✓' : '';
    check.setAttribute('aria-pressed', String(task.completed));
    check.setAttribute('aria-label', (task.completed ? 'Mark as pending: ' : 'Mark as completed: ') + task.title);
    li.appendChild(check);

    var body = document.createElement('div');
    body.className = 'task-body';

    var title = document.createElement('p');
    title.className = 'task-title';
    title.textContent = task.title; // textContent => XSS-safe
    body.appendChild(title);

    if (task.notes) {
      var notes = document.createElement('p');
      notes.className = 'task-notes';
      notes.textContent = task.notes;
      body.appendChild(notes);
    }

    var meta = document.createElement('div');
    meta.className = 'task-meta';

    var badge = document.createElement('span');
    badge.className = 'badge badge-' + task.priority;
    badge.textContent = task.priority;
    meta.appendChild(badge);

    if (task.dueDate) {
      var overdue = !task.completed && task.dueDate < todayISO();
      var due = document.createElement('span');
      due.className = 'badge ' + (overdue ? 'badge-overdue' : 'badge-due');
      due.textContent = (overdue ? '⚠ Overdue · ' : '📅 ') + formatDue(task.dueDate);
      meta.appendChild(due);
    }

    var created = document.createElement('span');
    created.className = 'task-created';
    created.textContent = 'Added ' + new Date(task.createdAt).toLocaleDateString(undefined,
      { day: 'numeric', month: 'short' });
    meta.appendChild(created);

    body.appendChild(meta);
    li.appendChild(body);

    var actions = document.createElement('div');
    actions.className = 'task-actions';

    var editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'task-action edit';
    editBtn.dataset.action = 'edit';
    editBtn.textContent = '✎';
    editBtn.setAttribute('aria-label', 'Edit task: ' + task.title);
    editBtn.title = 'Edit';

    var deleteBtn = document.createElement('button');
    deleteBtn.type = 'button';
    deleteBtn.className = 'task-action delete';
    deleteBtn.dataset.action = 'delete';
    deleteBtn.textContent = '🗑';
    deleteBtn.setAttribute('aria-label', 'Delete task: ' + task.title);
    deleteBtn.title = 'Delete';

    actions.appendChild(editBtn);
    actions.appendChild(deleteBtn);
    li.appendChild(actions);
    return li;
  }

  function renderList() {
    var list = visibleTasks();
    els.taskList.replaceChildren.apply(els.taskList, list.map(buildTaskElement));

    var searching = state.search.trim().length > 0;
    els.listMeta.textContent =
      'Showing ' + list.length + ' of ' + state.tasks.length + ' task' +
      (state.tasks.length === 1 ? '' : 's') +
      (searching ? ' matching “' + state.search.trim() + '”' : '');

    var isEmpty = list.length === 0;
    els.emptyState.hidden = !isEmpty;
    els.taskList.hidden = isEmpty;
    if (isEmpty) {
      if (state.tasks.length === 0) {
        els.emptyTitle.textContent = 'No tasks yet';
        els.emptyText.textContent = 'Add your first task above and start getting things done.';
      } else if (searching) {
        els.emptyTitle.textContent = 'No matches found';
        els.emptyText.textContent = 'Nothing matches “' + state.search.trim() + '”. Try a different search.';
      } else if (state.view === 'completed' || state.statusFilter === 'completed') {
        els.emptyTitle.textContent = 'Nothing completed yet';
        els.emptyText.textContent = 'Complete a task and it will show up here.';
      } else {
        els.emptyTitle.textContent = 'All clear here 🎉';
        els.emptyText.textContent = 'No tasks in this view. Enjoy the calm — or add a new one.';
      }
    }
  }

  function render() {
    renderStats();
    renderList();
    // Sync active states on nav + chips.
    els.sideNav.querySelectorAll('.side-link').forEach(function (btn) {
      btn.classList.toggle('is-active', btn.dataset.view === state.view);
    });
    els.filterChips.querySelectorAll('.chip').forEach(function (chip) {
      chip.classList.toggle('is-active', chip.dataset.filter === state.statusFilter);
    });
  }

  /* ---------- Task operations ---------- */
  function addTask(event) {
    event.preventDefault();
    var result = validateTitle(els.taskTitle.value);
    if (!result.ok) {
      showError(els.formError, els.taskTitle, result.message);
      return;
    }
    var notes = els.taskNotes.value.trim();
    if (notes.length > MAX_NOTES) {
      showError(els.formError, els.taskNotes, 'Notes are too long — keep them under ' + MAX_NOTES + ' characters.');
      return;
    }
    clearError(els.formError, els.taskTitle);

    state.tasks.unshift({
      id: makeId(),
      title: result.title,
      notes: notes,
      priority: PRIORITIES.indexOf(els.taskPriority.value) !== -1 ? els.taskPriority.value : 'medium',
      completed: false,
      dueDate: /^\d{4}-\d{2}-\d{2}$/.test(els.taskDue.value) ? els.taskDue.value : '',
      createdAt: Date.now(),
      completedAt: null
    });
    saveTasks();
    render();

    els.taskTitle.value = '';
    els.taskNotes.value = '';
    els.taskDue.value = '';
    els.taskTitle.focus();
    showToast('Task added ✓');
  }

  function findTask(id) {
    return state.tasks.find(function (t) { return t.id === id; }) || null;
  }

  function toggleTask(id) {
    var task = findTask(id);
    if (!task) return;
    task.completed = !task.completed;
    task.completedAt = task.completed ? Date.now() : null;
    saveTasks();
    render();
    showToast(task.completed ? 'Task completed 🎉' : 'Task moved back to pending');
  }

  function deleteTask(id) {
    var index = state.tasks.findIndex(function (t) { return t.id === id; });
    if (index === -1) return;
    lastDeleted = { task: state.tasks[index], index: index };
    state.tasks.splice(index, 1);
    saveTasks();
    render();
    showToast('Task deleted', true);
  }

  function undoDelete() {
    if (!lastDeleted) return;
    var restoreAt = Math.min(lastDeleted.index, state.tasks.length);
    state.tasks.splice(restoreAt, 0, lastDeleted.task);
    lastDeleted = null;
    saveTasks();
    render();
    hideToast();
    showToast('Task restored ✓');
  }

  function clearCompleted() {
    var before = state.tasks.length;
    state.tasks = state.tasks.filter(function (t) { return !t.completed; });
    var removed = before - state.tasks.length;
    if (removed === 0) return;
    saveTasks();
    render();
    showToast(removed + ' completed task' + (removed === 1 ? '' : 's') + ' cleared');
  }

  /* ---------- Edit dialog ---------- */
  function openEdit(id) {
    var task = findTask(id);
    if (!task) return;
    state.editingId = id;
    els.editTitle.value = task.title;
    els.editNotes.value = task.notes;
    els.editPriority.value = task.priority;
    els.editDue.value = task.dueDate;
    clearError(els.editError, els.editTitle);
    els.editBackdrop.hidden = false;
    els.editTitle.focus();
    els.editTitle.select();
  }

  function closeEdit() {
    els.editBackdrop.hidden = true;
    state.editingId = null;
  }

  function saveEdit(event) {
    event.preventDefault();
    var task = findTask(state.editingId);
    if (!task) { closeEdit(); return; }

    var result = validateTitle(els.editTitle.value);
    if (!result.ok) {
      showError(els.editError, els.editTitle, result.message);
      return;
    }
    var notes = els.editNotes.value.trim();
    if (notes.length > MAX_NOTES) {
      showError(els.editError, els.editNotes, 'Notes are too long — keep them under ' + MAX_NOTES + ' characters.');
      return;
    }

    task.title = result.title;
    task.notes = notes;
    task.priority = PRIORITIES.indexOf(els.editPriority.value) !== -1 ? els.editPriority.value : task.priority;
    task.dueDate = /^\d{4}-\d{2}-\d{2}$/.test(els.editDue.value) ? els.editDue.value : '';
    saveTasks();
    closeEdit();
    render();
    showToast('Task updated ✓');
  }

  /* ---------- Theme ---------- */
  function applyTheme(theme, persist) {
    document.documentElement.setAttribute('data-theme', theme);
    els.themeIcon.textContent = theme === 'dark' ? '☀' : '☾';
    els.themeToggle.setAttribute('aria-pressed', String(theme === 'dark'));
    if (persist) storageSet(THEME_KEY, theme);
  }

  function toggleTheme() {
    var current = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
    var next = current === 'dark' ? 'light' : 'dark';
    applyTheme(next, true);
    showToast(next === 'dark' ? 'Dark mode on 🌙' : 'Light mode on ☀️');
  }

  /* ---------- Events ---------- */
  function bindEvents() {
    els.addForm.addEventListener('submit', addTask);
    els.taskTitle.addEventListener('input', function () { clearError(els.formError, els.taskTitle); });

    els.searchInput.addEventListener('input', function () {
      state.search = els.searchInput.value;
      els.clearSearchBtn.hidden = state.search.length === 0;
      renderList();
    });
    els.clearSearchBtn.addEventListener('click', function () {
      els.searchInput.value = '';
      state.search = '';
      els.clearSearchBtn.hidden = true;
      renderList();
      els.searchInput.focus();
    });

    els.themeToggle.addEventListener('click', toggleTheme);

    els.sideNav.addEventListener('click', function (event) {
      var btn = event.target.closest('.side-link');
      if (!btn) return;
      state.view = btn.dataset.view;
      render();
    });

    els.filterChips.addEventListener('click', function (event) {
      var chip = event.target.closest('.chip');
      if (!chip) return;
      state.statusFilter = chip.dataset.filter;
      render();
    });

    els.sortSelect.addEventListener('change', function () {
      state.sort = els.sortSelect.value;
      renderList();
    });

    els.clearCompletedBtn.addEventListener('click', clearCompleted);

    els.emptyAddBtn.addEventListener('click', function () {
      els.taskTitle.focus();
      els.taskTitle.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });

    // One delegated listener handles toggle / edit / delete for every task,
    // including tasks added later — no per-item wiring to forget.
    els.taskList.addEventListener('click', function (event) {
      var btn = event.target.closest('[data-action]');
      if (!btn) return;
      var item = event.target.closest('.task');
      if (!item) return;
      var id = item.dataset.id;
      if (btn.dataset.action === 'toggle') toggleTask(id);
      else if (btn.dataset.action === 'edit') openEdit(id);
      else if (btn.dataset.action === 'delete') deleteTask(id);
    });

    els.editForm.addEventListener('submit', saveEdit);
    els.editCancelBtn.addEventListener('click', closeEdit);
    els.editCloseBtn.addEventListener('click', closeEdit);
    els.editBackdrop.addEventListener('click', function (event) {
      if (event.target === els.editBackdrop) closeEdit();
    });
    els.editTitle.addEventListener('input', function () { clearError(els.editError, els.editTitle); });

    els.toastActionBtn.addEventListener('click', undoDelete);
    els.toastCloseBtn.addEventListener('click', hideToast);

    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape') {
        if (!els.editBackdrop.hidden) closeEdit();
        else if (!els.toast.hidden) hideToast();
        return;
      }
      var typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
      if (event.key === '/' && !typing) {
        event.preventDefault();
        els.searchInput.focus();
      }
    });
  }

  /* ---------- Init ---------- */
  function init() {
    var loaded = loadTasks();
    if (loaded === null && !storageGet(SEEDED_KEY)) {
      // Very first visit: show a few sample tasks so the dashboard is alive.
      state.tasks = seedTasks();
      storageSet(SEEDED_KEY, '1');
      saveTasks();
    } else {
      state.tasks = loaded || [];
    }

    var theme = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
    applyTheme(theme, false);

    els.todayLine.textContent = new Date().toLocaleDateString(undefined,
      { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) +
      ' · Stay focused. Get things done.';

    bindEvents();
    render();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
