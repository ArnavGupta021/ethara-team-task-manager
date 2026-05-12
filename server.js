require("dotenv").config();

const fs = require("fs");
const path = require("path");
const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const initSqlJs = require("sql.js");
const { z } = require("zod");

const app = express();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || "dev-secret-change-before-deploying";
const dbPath = process.env.SQLITE_PATH || path.join(__dirname, "data", "team-task-manager.sqlite");

let db;

app.use(helmet({ contentSecurityPolicy: false }));
app.use(cors());
app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(__dirname, "public")));

const signupSchema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters"),
  email: z.string().trim().email("Enter a valid email").toLowerCase(),
  password: z.string().min(6, "Password must be at least 6 characters"),
  role: z.enum(["admin", "member"]).default("member")
});

const loginSchema = z.object({
  email: z.string().trim().email().toLowerCase(),
  password: z.string().min(1)
});

const projectSchema = z.object({
  name: z.string().trim().min(3, "Project name must be at least 3 characters"),
  description: z.string().trim().max(1000).optional().default(""),
  memberIds: z.array(z.number().int().positive()).optional().default([])
});

const taskSchema = z.object({
  title: z.string().trim().min(3, "Task title must be at least 3 characters"),
  description: z.string().trim().max(1500).optional().default(""),
  projectId: z.number().int().positive(),
  assignedTo: z.number().int().positive(),
  status: z.enum(["todo", "in_progress", "done"]).default("todo"),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
  priority: z.enum(["low", "medium", "high"]).default("medium")
});

const taskStatusSchema = z.object({
  status: z.enum(["todo", "in_progress", "done"])
});

function saveDb() {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  fs.writeFileSync(dbPath, Buffer.from(db.export()));
}

function run(sql, params = [], persist = true) {
  db.run(sql, params);
  if (persist) saveDb();
}

function get(sql, params = []) {
  const stmt = db.prepare(sql);
  try {
    stmt.bind(params);
    return stmt.step() ? stmt.getAsObject() : undefined;
  } finally {
    stmt.free();
  }
}

function all(sql, params = []) {
  const stmt = db.prepare(sql);
  const rows = [];
  try {
    stmt.bind(params);
    while (stmt.step()) rows.push(stmt.getAsObject());
    return rows;
  } finally {
    stmt.free();
  }
}

function transaction(work) {
  run("BEGIN", [], false);
  try {
    const result = work();
    run("COMMIT", [], false);
    saveDb();
    return result;
  } catch (error) {
    run("ROLLBACK", [], false);
    throw error;
  }
}

async function initDb() {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const SQL = await initSqlJs();
  const fileBuffer = fs.existsSync(dbPath) ? fs.readFileSync(dbPath) : null;
  db = fileBuffer ? new SQL.Database(fileBuffer) : new SQL.Database();

  db.run("PRAGMA foreign_keys = ON");
  db.run(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('admin', 'member')),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS projects (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS project_members (
      project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (project_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      assigned_to INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      status TEXT NOT NULL CHECK (status IN ('todo', 'in_progress', 'done')) DEFAULT 'todo',
      priority TEXT NOT NULL CHECK (priority IN ('low', 'medium', 'high')) DEFAULT 'medium',
      due_date TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);
  saveDb();
}

function formatUser(row) {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    createdAt: row.created_at
  };
}

function createToken(user) {
  return jwt.sign(
    { id: user.id, email: user.email, role: user.role, name: user.name },
    JWT_SECRET,
    { expiresIn: "7d" }
  );
}

function validate(schema) {
  return (req, res, next) => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        message: "Validation failed",
        errors: parsed.error.errors.map((error) => error.message)
      });
    }
    req.body = parsed.data;
    return next();
  };
}

function auth(req, res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;
  if (!token) return res.status(401).json({ message: "Authentication required" });

  try {
    const payload = jwt.verify(token, JWT_SECRET);
    const user = get("SELECT id, name, email, role, created_at FROM users WHERE id = ?", [payload.id]);
    if (!user) return res.status(401).json({ message: "User no longer exists" });
    req.user = formatUser(user);
    return next();
  } catch (error) {
    return res.status(401).json({ message: "Invalid or expired token" });
  }
}

function requireAdmin(req, res, next) {
  if (req.user.role !== "admin") {
    return res.status(403).json({ message: "Admin access required" });
  }
  return next();
}

function ensureProjectAccess(projectId, user) {
  if (user.role === "admin") {
    return Boolean(get("SELECT id FROM projects WHERE id = ? AND owner_id = ?", [projectId, user.id]));
  }
  return Boolean(get("SELECT 1 FROM project_members WHERE project_id = ? AND user_id = ?", [projectId, user.id]));
}

app.get("/api/health", (req, res) => {
  res.json({ ok: true, app: "Team Task Manager", database: "SQLite" });
});

app.post("/api/auth/signup", validate(signupSchema), async (req, res, next) => {
  try {
    const { name, email, password, role } = req.body;
    const passwordHash = await bcrypt.hash(password, 12);
    run("INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)", [name, email, passwordHash, role]);
    const user = formatUser(get("SELECT id, name, email, role, created_at FROM users WHERE id = last_insert_rowid()"));
    res.status(201).json({ user, token: createToken(user) });
  } catch (error) {
    if (String(error.message).includes("UNIQUE")) {
      return res.status(409).json({ message: "Email is already registered" });
    }
    return next(error);
  }
});

app.post("/api/auth/login", validate(loginSchema), async (req, res, next) => {
  try {
    const userRow = get("SELECT * FROM users WHERE email = ?", [req.body.email]);
    if (!userRow || !(await bcrypt.compare(req.body.password, userRow.password_hash))) {
      return res.status(401).json({ message: "Invalid email or password" });
    }
    const user = formatUser(userRow);
    return res.json({ user, token: createToken(user) });
  } catch (error) {
    return next(error);
  }
});

app.get("/api/me", auth, (req, res) => {
  res.json({ user: req.user });
});

app.get("/api/users", auth, (req, res) => {
  const users = all("SELECT id, name, email, role, created_at FROM users ORDER BY name ASC");
  res.json({ users: users.map(formatUser) });
});

app.get("/api/projects", auth, (req, res) => {
  const projects = req.user.role === "admin"
    ? all(`
      SELECT p.*, COUNT(pm.user_id) AS member_count
      FROM projects p
      LEFT JOIN project_members pm ON pm.project_id = p.id
      WHERE p.owner_id = ?
      GROUP BY p.id
      ORDER BY p.created_at DESC
    `, [req.user.id])
    : all(`
      SELECT p.*, COUNT(pm2.user_id) AS member_count
      FROM projects p
      JOIN project_members pm ON pm.project_id = p.id AND pm.user_id = ?
      LEFT JOIN project_members pm2 ON pm2.project_id = p.id
      GROUP BY p.id
      ORDER BY p.created_at DESC
    `, [req.user.id]);
  res.json({ projects });
});

app.post("/api/projects", auth, requireAdmin, validate(projectSchema), (req, res, next) => {
  try {
    const project = transaction(() => {
      run("INSERT INTO projects (name, description, owner_id) VALUES (?, ?, ?)", [req.body.name, req.body.description, req.user.id], false);
      const created = get("SELECT * FROM projects WHERE id = last_insert_rowid()");
      [...new Set([...req.body.memberIds, req.user.id])].forEach((memberId) => {
        run("INSERT OR IGNORE INTO project_members (project_id, user_id) VALUES (?, ?)", [created.id, memberId], false);
      });
      return created;
    });
    res.status(201).json({ project });
  } catch (error) {
    next(error);
  }
});

app.get("/api/projects/:id/members", auth, (req, res) => {
  const projectId = Number(req.params.id);
  if (!ensureProjectAccess(projectId, req.user)) {
    return res.status(404).json({ message: "Project not found" });
  }
  const members = all(`
    SELECT u.id, u.name, u.email, u.role, u.created_at
    FROM project_members pm
    JOIN users u ON u.id = pm.user_id
    WHERE pm.project_id = ?
    ORDER BY u.name ASC
  `, [projectId]);
  return res.json({ members: members.map(formatUser) });
});

app.post("/api/projects/:id/members", auth, requireAdmin, (req, res, next) => {
  try {
    const projectId = Number(req.params.id);
    const memberIds = z.array(z.number().int().positive()).parse(req.body.memberIds || []);
    if (!ensureProjectAccess(projectId, req.user)) {
      return res.status(404).json({ message: "Project not found" });
    }
    transaction(() => {
      [...new Set(memberIds)].forEach((memberId) => {
        run("INSERT OR IGNORE INTO project_members (project_id, user_id) VALUES (?, ?)", [projectId, memberId], false);
      });
    });
    return res.json({ message: "Members updated" });
  } catch (error) {
    return next(error);
  }
});

app.get("/api/tasks", auth, (req, res) => {
  const tasks = all(`
    SELECT t.*, p.name AS project_name, assignee.name AS assignee_name, creator.name AS creator_name
    FROM tasks t
    JOIN projects p ON p.id = t.project_id
    JOIN users assignee ON assignee.id = t.assigned_to
    JOIN users creator ON creator.id = t.created_by
    WHERE (
      ? = 'admin' AND p.owner_id = ?
    ) OR (
      ? = 'member' AND (t.assigned_to = ? OR EXISTS (
        SELECT 1 FROM project_members pm WHERE pm.project_id = p.id AND pm.user_id = ?
      ))
    )
    ORDER BY t.due_date IS NULL, t.due_date ASC, t.created_at DESC
  `, [req.user.role, req.user.id, req.user.role, req.user.id, req.user.id]);
  res.json({ tasks });
});

app.post("/api/tasks", auth, requireAdmin, validate(taskSchema), (req, res, next) => {
  try {
    const { title, description, projectId, assignedTo, status, dueDate, priority } = req.body;
    if (!ensureProjectAccess(projectId, req.user)) {
      return res.status(404).json({ message: "Project not found" });
    }
    const membership = get("SELECT 1 FROM project_members WHERE project_id = ? AND user_id = ?", [projectId, assignedTo]);
    if (!membership) {
      return res.status(400).json({ message: "Assigned user must be a project member" });
    }
    run(`
      INSERT INTO tasks (title, description, project_id, assigned_to, created_by, status, due_date, priority)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `, [title, description, projectId, assignedTo, req.user.id, status, dueDate || null, priority]);
    const task = get("SELECT * FROM tasks WHERE id = last_insert_rowid()");
    return res.status(201).json({ task });
  } catch (error) {
    return next(error);
  }
});

app.patch("/api/tasks/:id/status", auth, validate(taskStatusSchema), (req, res) => {
  const task = get(`
    SELECT t.*, p.owner_id
    FROM tasks t
    JOIN projects p ON p.id = t.project_id
    WHERE t.id = ?
  `, [Number(req.params.id)]);

  if (!task) return res.status(404).json({ message: "Task not found" });

  const canUpdate = req.user.role === "admin"
    ? task.owner_id === req.user.id
    : task.assigned_to === req.user.id;
  if (!canUpdate) {
    return res.status(403).json({ message: "You can only update your own assigned tasks" });
  }

  run("UPDATE tasks SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?", [req.body.status, task.id]);
  return res.json({ task: get("SELECT * FROM tasks WHERE id = ?", [task.id]) });
});

app.get("/api/dashboard", auth, (req, res) => {
  const visibleWhere = req.user.role === "admin" ? "p.owner_id = ?" : "t.assigned_to = ?";
  const stats = get(`
    SELECT
      COUNT(*) AS total,
      SUM(CASE WHEN status = 'todo' THEN 1 ELSE 0 END) AS todo,
      SUM(CASE WHEN status = 'in_progress' THEN 1 ELSE 0 END) AS in_progress,
      SUM(CASE WHEN status = 'done' THEN 1 ELSE 0 END) AS done,
      SUM(CASE WHEN due_date < DATE('now') AND status <> 'done' THEN 1 ELSE 0 END) AS overdue
    FROM tasks t
    JOIN projects p ON p.id = t.project_id
    WHERE ${visibleWhere}
  `, [req.user.id]);

  const upcoming = all(`
    SELECT t.id, t.title, t.status, t.priority, t.due_date, p.name AS project_name
    FROM tasks t
    JOIN projects p ON p.id = t.project_id
    WHERE ${visibleWhere} AND t.status <> 'done'
    ORDER BY t.due_date IS NULL, t.due_date ASC,
      CASE t.priority WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END
    LIMIT 5
  `, [req.user.id]);

  res.json({
    stats: {
      total: stats.total || 0,
      todo: stats.todo || 0,
      in_progress: stats.in_progress || 0,
      done: stats.done || 0,
      overdue: stats.overdue || 0
    },
    upcoming
  });
});

app.get("*", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

app.use((error, req, res, next) => {
  console.error(error);
  if (error instanceof z.ZodError) {
    return res.status(400).json({ message: "Validation failed", errors: error.errors.map((item) => item.message) });
  }
  return res.status(500).json({ message: "Something went wrong" });
});

initDb()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`Team Task Manager running on port ${PORT}`);
      console.log(`SQLite database: ${dbPath}`);
    });
  })
  .catch((error) => {
    console.error("Failed to initialize SQLite database", error);
    process.exit(1);
  });
