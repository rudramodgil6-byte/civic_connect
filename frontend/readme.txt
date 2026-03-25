GeoTag / Civic Connect - Setup & Run (Step-by-step)

What this project is
- A Vite + React frontend with a Node/Express + MongoDB backend.
- The backend exposes REST APIs for signup/login and complaints.

Folder layout
- frontend/  -> Vite + React app (run npm commands here)
- backend/   -> Express API server
- database/  -> local MongoDB data under database/.mongodb/

Step 1: Install prerequisites
- Install Node.js (LTS) and npm. This runs the frontend and backend tooling.
- Install MongoDB Community Server (or have access to MongoDB Atlas).
  This project expects a MongoDB database for users and complaints.

Step 2: Install frontend dependencies (frontend folder)
- Command:
  cd frontend
  npm install
- Why: downloads the frontend build tooling (Vite) and UI dependencies.

Step 3: Install backend dependencies (backend folder)
- Command:
  cd ..\backend
  npm install
- Why: downloads Express, Mongoose, and other server libraries.

Step 4: Configure environment (optional but recommended)
- Create a .env file in the project root or in backend/.
- Minimum setting if you use local MongoDB:
  MONGODB_URI=mongodb://127.0.0.1:27017/geotag
- Optional email settings if you want notification emails to work:
  EMAILJS_SERVICE_ID=...
  EMAILJS_TEMPLATE_ID=...
  EMAILJS_OTP_TEMPLATE_ID=...
  EMAILJS_PUBLIC_KEY=...
  EMAILJS_PRIVATE_KEY=...
  SMTP_HOST=...
  SMTP_PORT=587
  SMTP_SECURE=false
  SMTP_USER=...
  SMTP_PASS=...
  SMTP_FROM=...
- Why: these values control database connection and email sending.

Step 5: Start MongoDB (local)
- Command (from frontend folder):
  npm run db:start
- Why: starts a local MongoDB server on 127.0.0.1:27017 and stores data under database/.mongodb/.
- Check status:
  npm run db:status
- Stop it later:
  npm run db:stop

Step 6: Start the full app (frontend + backend)
- Command (from frontend folder):
  npm run dev
- Why: runs Vite for the frontend and Nodemon for the backend together.

Step 7: Open the app
- Frontend (Vite): http://localhost:5173
- Backend health check: http://localhost:5000
- Why: the frontend is served by Vite; the backend API listens on port 5000 by default.

Common troubleshooting
- MongoDB connection failed: confirm MongoDB is running and MONGODB_URI is correct.
- Port in use: stop the process on that port or change PORT in .env.
- Emails not sending: configure EMAILJS_* or SMTP_* in .env.

Useful scripts (run inside frontend/)
- npm run dev          -> start frontend + backend together
- npm run dev:frontend -> start only the Vite frontend
- npm run build        -> build frontend for production
- npm run preview      -> preview the built frontend
- npm run db:start     -> start local MongoDB (Windows PowerShell script)
- npm run db:status    -> check MongoDB status
- npm run db:stop      -> stop local MongoDB
