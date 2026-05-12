const state = {
  token: localStorage.getItem("ttm_token"),
  user: JSON.parse(localStorage.getItem("ttm_user") || "null"),
  users: [],
  projects: [],
  tasks: [],
  view: "dashboard"
};

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => Array.from(document.querySelectorAll(selector));

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function setMessage(target, message, ok = false) {
  const element = $(target);
  element.textContent = message || "";
  element.style.color = ok ? "#067647" : "#b42318";
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(state.token ? { Authorization: `Bearer ${state.token}` } : {}),
      ...(options.headers || {})
    }
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.message || "Request failed");
  }
  return data;
}

function formData(form) {
  return Object.fromEntries(new FormData(form).entries());
}

function saveSession(data) {
  state.token = data.token;
  state.user = data.user;
  localStorage.setItem("ttm_token", data.token);
  localStorage.setItem("ttm_user", JSON.stringify(data.user));
}

function clearSession() {
  state.token = null;
  state.user = null;
  localStorage.removeItem("ttm_token");
  localStorage.removeItem("ttm_user");
}

function renderShell() {
  $("#authScreen").classList.toggle("hidden", Boolean(state.user));
  $("#appScreen").classList.toggle("hidden", !state.user);
  if (!state.user) return;

  $("#currentUserName").textContent = state.user.name;
  $("#currentUserRole").textContent = state.user.role;
  $$(".admin-only").forEach((item) => item.classList.toggle("hidden", state.user.role !== "admin"));
}

function statusLabel(status) {
  return status.replace("_", " ");
}

function dateText(value) {
  if (!value) return "No due date";
  return new Date(value).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

function isOverdue(task) {
  if (!task.due_date || task.status === "done") return false;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return new Date(task.due_date) < today;
}

function renderDashboard(data) {
  $("#statTotal").textContent = data.stats.total || 0;
  $("#statTodo").textContent = data.stats.todo || 0;
  $("#statProgress").textContent = data.stats.in_progress || 0;
  $("#statDone").textContent = data.stats.done || 0;
  $("#statOverdue").textContent = data.stats.overdue || 0;

  $("#upcomingList").innerHTML = data.upcoming.length
    ? data.upcoming.map((task) => `
      <article class="item">
        <div class="item-header">
          <div>
            <h4>${escapeHtml(task.title)}</h4>
            <p class="meta">${escapeHtml(task.project_name)} - ${dateText(task.due_date)}</p>
          </div>
          <span class="pill ${task.status}">${statusLabel(task.status)}</span>
        </div>
        <div class="pill-row">
          <span class="pill ${task.priority}">${task.priority}</span>
          ${isOverdue(task) ? '<span class="pill overdue">Overdue</span>' : ""}
        </div>
      </article>
    `).join("")
    : '<article class="item"><p class="meta">No pending tasks yet.</p></article>';
}

function renderProjects() {
  $("#projectsList").innerHTML = state.projects.length
    ? state.projects.map((project) => `
      <article class="item">
        <div class="item-header">
          <div>
            <h4>${escapeHtml(project.name)}</h4>
            <p class="meta">${escapeHtml(project.description || "No description")}</p>
          </div>
          <span class="pill">${project.member_count} members</span>
        </div>
      </article>
    `).join("")
    : '<article class="item"><p class="meta">No projects available.</p></article>';
}

function renderTasks() {
  $("#tasksList").innerHTML = state.tasks.length
    ? state.tasks.map((task) => {
      const canUpdate = state.user.role === "admin" || task.assigned_to === state.user.id;
      return `
        <article class="item">
          <div class="item-header">
            <div>
              <h4>${escapeHtml(task.title)}</h4>
              <p class="meta">${escapeHtml(task.project_name)} - assigned to ${escapeHtml(task.assignee_name)} - due ${dateText(task.due_date)}</p>
            </div>
            <span class="pill ${task.status}">${statusLabel(task.status)}</span>
          </div>
          <p>${escapeHtml(task.description || "No description")}</p>
          <div class="pill-row">
            <span class="pill ${task.priority}">${task.priority}</span>
            ${isOverdue(task) ? '<span class="pill overdue">Overdue</span>' : ""}
          </div>
          ${canUpdate ? `
            <div class="task-actions">
              <select data-task-status="${task.id}">
                <option value="todo" ${task.status === "todo" ? "selected" : ""}>Todo</option>
                <option value="in_progress" ${task.status === "in_progress" ? "selected" : ""}>In Progress</option>
                <option value="done" ${task.status === "done" ? "selected" : ""}>Done</option>
              </select>
              <button class="secondary" data-save-status="${task.id}">Update status</button>
            </div>
          ` : ""}
        </article>
      `;
    }).join("")
    : '<article class="item"><p class="meta">No tasks available.</p></article>';
}

function renderTeam() {
  $("#teamList").innerHTML = state.users.length
    ? state.users.map((user) => `
      <article class="item">
        <div class="item-header">
          <div>
            <h4>${escapeHtml(user.name)}</h4>
            <p class="meta">${escapeHtml(user.email)}</p>
          </div>
          <span class="pill">${user.role}</span>
        </div>
      </article>
    `).join("")
    : '<article class="item"><p class="meta">No users yet.</p></article>';
}

function fillSelects() {
  const memberOptions = state.users
    .map((user) => `<option value="${user.id}">${escapeHtml(user.name)} (${user.role})</option>`)
    .join("");
  $("#projectMembers").innerHTML = memberOptions;
  $("#taskAssignee").innerHTML = memberOptions;
  $("#taskProject").innerHTML = state.projects
    .map((project) => `<option value="${project.id}">${escapeHtml(project.name)}</option>`)
    .join("");
}

function setView(view) {
  state.view = view;
  const labels = {
    dashboard: ["Dashboard", "Overview"],
    projects: ["Projects", "Project management"],
    tasks: ["Tasks", "Task tracking"],
    team: ["Team", "People"]
  };
  $$(".view").forEach((element) => element.classList.add("hidden"));
  $(`#${view}View`).classList.remove("hidden");
  $$(".nav").forEach((item) => item.classList.toggle("active", item.dataset.view === view));
  $("#viewEyebrow").textContent = labels[view][0];
  $("#viewTitle").textContent = labels[view][1];
}

async function loadAll() {
  if (!state.user) return;
  setMessage("#appMessage", "");
  const [dashboard, users, projects, tasks] = await Promise.all([
    api("/api/dashboard"),
    api("/api/users"),
    api("/api/projects"),
    api("/api/tasks")
  ]);
  state.users = users.users;
  state.projects = projects.projects;
  state.tasks = tasks.tasks;
  renderDashboard(dashboard);
  renderProjects();
  renderTasks();
  renderTeam();
  fillSelects();
}

function bindEvents() {
  $$(".tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      const login = tab.dataset.authTab === "login";
      $$(".tab").forEach((item) => item.classList.toggle("active", item === tab));
      $("#loginForm").classList.toggle("hidden", !login);
      $("#signupForm").classList.toggle("hidden", login);
      setMessage("#authMessage", "");
    });
  });

  $("#loginForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      const data = await api("/api/auth/login", {
        method: "POST",
        body: JSON.stringify(formData(event.currentTarget))
      });
      saveSession(data);
      renderShell();
      await loadAll();
    } catch (error) {
      setMessage("#authMessage", error.message);
    }
  });

  $("#signupForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      const data = await api("/api/auth/signup", {
        method: "POST",
        body: JSON.stringify(formData(event.currentTarget))
      });
      saveSession(data);
      renderShell();
      await loadAll();
    } catch (error) {
      setMessage("#authMessage", error.message);
    }
  });

  $("#logoutBtn").addEventListener("click", () => {
    clearSession();
    renderShell();
  });

  $("#refreshBtn").addEventListener("click", loadAll);

  $$(".nav").forEach((item) => {
    item.addEventListener("click", () => setView(item.dataset.view));
  });

  $("#projectForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      const data = formData(event.currentTarget);
      const memberIds = Array.from($("#projectMembers").selectedOptions).map((option) => Number(option.value));
      await api("/api/projects", {
        method: "POST",
        body: JSON.stringify({ ...data, memberIds })
      });
      event.currentTarget.reset();
      setMessage("#appMessage", "Project created", true);
      await loadAll();
    } catch (error) {
      setMessage("#appMessage", error.message);
    }
  });

  $("#taskForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      const data = formData(event.currentTarget);
      await api("/api/tasks", {
        method: "POST",
        body: JSON.stringify({
          ...data,
          projectId: Number(data.projectId),
          assignedTo: Number(data.assignedTo),
          dueDate: data.dueDate || null
        })
      });
      event.currentTarget.reset();
      setMessage("#appMessage", "Task created", true);
      await loadAll();
    } catch (error) {
      setMessage("#appMessage", error.message);
    }
  });

  $("#tasksList").addEventListener("click", async (event) => {
    const button = event.target.closest("[data-save-status]");
    if (!button) return;
    try {
      const id = button.dataset.saveStatus;
      const status = document.querySelector(`[data-task-status="${id}"]`).value;
      await api(`/api/tasks/${id}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status })
      });
      setMessage("#appMessage", "Task status updated", true);
      await loadAll();
    } catch (error) {
      setMessage("#appMessage", error.message);
    }
  });
}

async function boot() {
  bindEvents();
  renderShell();
  setView("dashboard");
  if (state.user) {
    try {
      await loadAll();
    } catch (error) {
      clearSession();
      renderShell();
      setMessage("#authMessage", "Please login again.");
    }
  }
}

boot();
