# GeoTag Backend Setup

## Prerequisites
- Node.js installed
- MongoDB running on localhost:27017

## Installation

1. Navigate to the backend folder:
```bash
cd backend
```

2. Install dependencies:
```bash
npm install
```

3. Start the server:
```bash
npm start
```

For development mode with auto-reload:
```bash
npm run dev
```

The server will run on `http://localhost:5000`

## Environment Variables

Create `backend/.env` (or update it) with:

```bash
MONGODB_URI=mongodb://127.0.0.1:27017/geotag
PORT=5000

# EmailJS (for resolved complaint notification emails)
EMAILJS_SERVICE_ID=your_service_id
EMAILJS_TEMPLATE_ID=your_template_id
EMAILJS_PUBLIC_KEY=your_public_key
EMAILJS_PRIVATE_KEY=optional_private_key
EMAILJS_APP_NAME=GeoTag
```

If EmailJS variables are missing, complaint status updates still work, but no email is sent.

## API Endpoints

### POST /api/signup
Create a new user account
- **Body:**
  ```json
  {
    "fullname": "John Doe",
    "email": "john@example.com",
    "phone": "+91 98765 43210",
    "password": "securepassword"
  }
  ```
- **Response:** User created successfully with 201 status

### PATCH /api/complaints/:id/status
Update complaint status (`Pending`, `In Progress`, `Resolved`).

When status changes to `Resolved`, backend attempts to send an email to the complaint reporter using EmailJS.

## Database
- MongoDB is expected to be running at `mongodb://localhost:27017/geotag`
- Database name: `geotag`
- Collection: `users`
