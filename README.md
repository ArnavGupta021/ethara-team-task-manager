# Team Task Manager

Full-stack Team Task Manager built for the Ethara.AI assignment. Users can sign up, log in, create projects, add team members, assign tasks, update task status, and view a dashboard with progress and overdue work. The app uses SQLite, so it runs locally without an external database.

## Features

- JWT authentication with password hashing
- Role-based access control for `admin` and `member`
- Project and team membership management
- Task creation, assignment, priority, due date, and status tracking
- Dashboard with total, todo, in-progress, done, overdue, and upcoming tasks
- REST API backed by SQLite
- Railway-ready single-service deployment

## Tech Stack

- Node.js
- Express.js
- SQLite
- Vanilla HTML/CSS/JavaScript frontend
- JWT, bcryptjs, Zod validation

## Local Setup

1. Install dependencies:

```bash
npm install
```

2. Create `.env` from `.env.example`:

```bash
cp .env.example .env
```

3. Add a long `JWT_SECRET`. `SQLITE_PATH` is optional and defaults to `./data/team-task-manager.sqlite`.

4. Start the app:

```bash
npm run dev
```

Open `http://localhost:3000`.

## Environment Variables

| Variable | Description |
| --- | --- |
| `JWT_SECRET` | Secret used to sign JWT tokens |
| `PORT` | Server port, Railway sets this automatically |
| `SQLITE_PATH` | Optional SQLite file path |

## API Endpoints

| Method | Endpoint | Access | Purpose |
| --- | --- | --- | --- |
| `POST` | `/api/auth/signup` | Public | Create user account |
| `POST` | `/api/auth/login` | Public | Login and receive JWT |
| `GET` | `/api/me` | Authenticated | Current user |
| `GET` | `/api/users` | Authenticated | List users |
| `GET` | `/api/projects` | Authenticated | List accessible projects |
| `POST` | `/api/projects` | Admin | Create project and add members |
| `GET` | `/api/projects/:id/members` | Project users | List project members |
| `POST` | `/api/projects/:id/members` | Admin | Add project members |
| `GET` | `/api/tasks` | Authenticated | List accessible tasks |
| `POST` | `/api/tasks` | Admin | Create task |
| `PATCH` | `/api/tasks/:id/status` | Admin or assignee | Update task status |
| `GET` | `/api/dashboard` | Authenticated | Dashboard stats |

## Railway Deployment

1. Push this project to GitHub.
2. Create a new Railway project from the GitHub repo.
3. Set `JWT_SECRET` with a long random value.
4. Railway will run `npm install` and `npm start`.
5. Open the generated Railway domain and test signup/login.

Note: SQLite is perfect for this assignment demo and simple deployment. For long-term production on Railway, add a persistent volume so data survives redeploys.

## Demo Video Flow

1. Sign up as an admin.
2. Sign up as a member in another browser or after logout.
3. Login as admin, create a project, and select the member.
4. Create a task assigned to the member with a due date.
5. Login as the member and update the task status.
6. Show the dashboard totals and overdue count.
