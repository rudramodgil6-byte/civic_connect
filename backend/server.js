const express = require('express');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const cors = require('cors');
const path = require('path');
const dotenv = require('dotenv');
const https = require('https');
const crypto = require('crypto');
const nodemailer = require('nodemailer');

// Load env from both project root and backend folder.
dotenv.config({ path: path.resolve(__dirname, '..', '.env') });
dotenv.config({ path: path.resolve(__dirname, '.env'), override: true });

const app = express();

// Middleware
app.use(cors());
app.use(express.json({ limit: '10mb' }));

// MongoDB connection URI (Atlas or local)
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/geotag';
const DUPLICATE_RADIUS_METERS = Number(process.env.DUPLICATE_RADIUS_METERS || 75);
const EMAILJS_SERVICE_ID = process.env.EMAILJS_SERVICE_ID || '';
const EMAILJS_TEMPLATE_ID = process.env.EMAILJS_TEMPLATE_ID || '';
const EMAILJS_OTP_TEMPLATE_ID = process.env.EMAILJS_OTP_TEMPLATE_ID || '';
const EMAILJS_PUBLIC_KEY = process.env.EMAILJS_PUBLIC_KEY || '';
const EMAILJS_PRIVATE_KEY = process.env.EMAILJS_PRIVATE_KEY || '';
const EMAILJS_APP_NAME = process.env.EMAILJS_APP_NAME || 'GeoTag';
const SMTP_HOST = process.env.SMTP_HOST || '';
const SMTP_PORT = Number(process.env.SMTP_PORT || 587);
const SMTP_SECURE = String(process.env.SMTP_SECURE || 'false').toLowerCase() === 'true';
const SMTP_USER = process.env.SMTP_USER || '';
const SMTP_PASS = process.env.SMTP_PASS || '';
const SMTP_FROM = process.env.SMTP_FROM || SMTP_USER || '';
const OTP_EXPIRY_MINUTES = Number(process.env.OTP_EXPIRY_MINUTES || 10);
const OTP_RESEND_COOLDOWN_SECONDS = Number(process.env.OTP_RESEND_COOLDOWN_SECONDS || 30);
const OTP_MAX_VERIFY_ATTEMPTS = Number(process.env.OTP_MAX_VERIFY_ATTEMPTS || 5);
const OTP_MAX_RESENDS = Number(process.env.OTP_MAX_RESENDS || 3);

// User Schema
const userSchema = new mongoose.Schema({
  fullname: {
    type: String,
    required: true
  },
  email: {
    type: String,
    required: true,
    unique: true
  },
  phone: {
    type: String,
    required: true
  },
  password: {
    type: String,
    required: true
  },
  createdAt: {
    type: Date,
    default: Date.now
  }
});

const pendingSignupSchema = new mongoose.Schema({
  fullname: {
    type: String,
    required: true,
    trim: true
  },
  email: {
    type: String,
    required: true,
    unique: true,
    lowercase: true,
    trim: true
  },
  phone: {
    type: String,
    required: true,
    trim: true
  },
  passwordHash: {
    type: String,
    required: true
  },
  otpHash: {
    type: String,
    required: true
  },
  otpExpiresAt: {
    type: Date,
    required: true
  },
  otpRequestedAt: {
    type: Date,
    required: true
  },
  verifyAttempts: {
    type: Number,
    default: 0
  },
  resendCount: {
    type: Number,
    default: 0
  },
  cleanupAt: {
    type: Date,
    required: true
  }
});
pendingSignupSchema.index({ cleanupAt: 1 }, { expireAfterSeconds: 0 });

// Complaint Schema
const complaintSchema = new mongoose.Schema({
  type: {
    type: String,
    required: true
  },
  lat: {
    type: Number,
    required: true
  },
  lng: {
    type: Number,
    required: true
  },
  description: {
    type: String,
    required: true,
    trim: true
  },
  photoDataUrl: {
    type: String,
    default: ''
  },
  status: {
    type: String,
    enum: ['Pending', 'In Progress', 'Resolved'],
    default: 'Pending'
  },
  userId: {
    type: String,
    required: true
  },
  userName: {
    type: String,
    default: 'Anonymous'
  },
  userEmail: {
    type: String,
    default: '',
    lowercase: true,
    trim: true
  },
  upvotes: {
    type: Number,
    default: 0
  },
  supporterEmails: {
    type: [String],
    default: []
  },
  createdAt: {
    type: Date,
    default: Date.now
  }
});

const User = mongoose.model('User', userSchema);
const PendingSignup = mongoose.model('PendingSignup', pendingSignupSchema);
const Complaint = mongoose.model('Complaint', complaintSchema);

function normalizeIssueType(value = '') {
  const normalized = String(value).trim().toLowerCase().replace(/\s+/g, ' ');

  if (!normalized || normalized === 'neutral') return '';
  if (normalized === 'pothole' || normalized === 'potholes') return 'Pothole';
  if (normalized === 'garbage' || normalized === 'street garbage') return 'Garbage';
  if (normalized === 'street light' || normalized === 'street lights') return 'Street Light';
  if (normalized === 'water leak' || normalized === 'water leaks') return 'Water Leak';
  if (normalized === 'light shortage' || normalized === 'light shortages') return 'Light Shortage';

  return String(value).trim();
}

function toRadians(value) {
  return (value * Math.PI) / 180;
}

function haversineDistanceMeters(lat1, lng1, lat2, lng2) {
  const earthRadiusMeters = 6371000;
  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) *
    Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return earthRadiusMeters * c;
}

function buildBoundingBox(lat, lng, radiusMeters) {
  const latDelta = radiusMeters / 111320;
  const lngDivisor = 111320 * Math.max(Math.cos(toRadians(lat)), 0.01);
  const lngDelta = radiusMeters / lngDivisor;

  return {
    minLat: lat - latDelta,
    maxLat: lat + latDelta,
    minLng: lng - lngDelta,
    maxLng: lng + lngDelta
  };
}

async function resolveReporterEmail(userEmail, userId) {
  if (userEmail && String(userEmail).trim()) {
    return String(userEmail).trim().toLowerCase();
  }

  if (!userId) return '';
  const user = await User.findById(userId, { email: 1 });
  return user?.email ? String(user.email).trim().toLowerCase() : '';
}

function isEmailJsConfigured() {
  return Boolean(EMAILJS_SERVICE_ID && EMAILJS_TEMPLATE_ID && EMAILJS_PUBLIC_KEY);
}

function isOtpEmailConfigured() {
  return Boolean(EMAILJS_SERVICE_ID && EMAILJS_OTP_TEMPLATE_ID && EMAILJS_PUBLIC_KEY);
}

function isSmtpConfigured() {
  return Boolean(SMTP_HOST && SMTP_PORT && SMTP_USER && SMTP_PASS && SMTP_FROM);
}

function generateOtpCode() {
  return crypto.randomInt(0, 1000000).toString().padStart(6, '0');
}

function isValidEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || '').trim());
}

function maskEmail(value) {
  const email = String(value || '').trim();
  const atIndex = email.indexOf('@');
  if (atIndex <= 1) return email;
  const name = email.slice(0, atIndex);
  const domain = email.slice(atIndex);
  return `${name[0]}${'*'.repeat(Math.max(1, name.length - 2))}${name[name.length - 1]}${domain}`;
}

function postJson(url, payload) {
  return new Promise((resolve, reject) => {
    const request = https.request(
      url,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        }
      },
      (response) => {
        let body = '';
        response.on('data', (chunk) => {
          body += chunk;
        });
        response.on('end', () => {
          resolve({
            statusCode: response.statusCode || 0,
            body
          });
        });
      }
    );

    request.on('error', reject);
    request.write(JSON.stringify(payload));
    request.end();
  });
}

async function sendResolvedComplaintEmail(complaint) {
  if (!isEmailJsConfigured()) {
    return { sent: false, reason: 'EMAILJS_NOT_CONFIGURED' };
  }

  const recipientEmail = await resolveReporterEmail(complaint.userEmail, complaint.userId);
  if (!recipientEmail) {
    return { sent: false, reason: 'RECIPIENT_EMAIL_NOT_FOUND' };
  }

  const locationText =
    Number.isFinite(Number(complaint.lat)) && Number.isFinite(Number(complaint.lng))
      ? `${Number(complaint.lat).toFixed(4)}, ${Number(complaint.lng).toFixed(4)}`
      : 'your area';

  const complaintTicket =
    String(complaint._id || '')
      ? `#${String(complaint._id || '').slice(-6).toUpperCase()}`
      : 'N/A';

  const payload = {
    service_id: EMAILJS_SERVICE_ID,
    template_id: EMAILJS_TEMPLATE_ID,
    user_id: EMAILJS_PUBLIC_KEY,
    template_params: {
      user_name: complaint.userName || 'Citizen',
      issue_type: complaint.type || 'General',
      location: locationText,
      complaint_id: complaintTicket,
      to_email: recipientEmail,
      to_name: complaint.userName || 'Citizen',
      complaint_type: complaint.type || 'General',
      complaint_status: 'Resolved',
      resolved_at: new Date().toLocaleString(),
      app_name: EMAILJS_APP_NAME
    }
  };

  if (EMAILJS_PRIVATE_KEY) {
    payload.accessToken = EMAILJS_PRIVATE_KEY;
  }

  const response = await postJson('https://api.emailjs.com/api/v1.0/email/send', payload);
  if (response.statusCode < 200 || response.statusCode >= 300) {
    throw new Error(`EmailJS failed with ${response.statusCode}: ${response.body || 'No response body'}`);
  }

  return { sent: true, reason: 'EMAIL_SENT' };
}

async function sendSignupOtpEmail({ email, fullname, otpCode }) {
  if (isSmtpConfigured()) {
    const transporter = nodemailer.createTransport({
      host: SMTP_HOST,
      port: SMTP_PORT,
      secure: SMTP_SECURE,
      auth: {
        user: SMTP_USER,
        pass: SMTP_PASS
      }
    });

    await transporter.sendMail({
      from: SMTP_FROM,
      to: email,
      subject: `${EMAILJS_APP_NAME} OTP Verification Code`,
      text: `Hello ${fullname || 'Citizen'}, your OTP is ${otpCode}. It expires in ${OTP_EXPIRY_MINUTES} minutes.`,
      html: `<p>Hello ${fullname || 'Citizen'},</p><p>Your OTP is <strong>${otpCode}</strong>.</p><p>It expires in ${OTP_EXPIRY_MINUTES} minutes.</p>`
    });
    return;
  }

  if (!isOtpEmailConfigured()) {
    throw new Error('OTP email service is not configured. Set SMTP_* variables or EmailJS OTP template.');
  }

  const payload = {
    service_id: EMAILJS_SERVICE_ID,
    template_id: EMAILJS_OTP_TEMPLATE_ID,
    user_id: EMAILJS_PUBLIC_KEY,
    template_params: {
      to_email: email,
      to_name: fullname || 'Citizen',
      user_name: fullname || 'Citizen',
      otp_code: otpCode,
      otp_expiry_minutes: OTP_EXPIRY_MINUTES,
      app_name: EMAILJS_APP_NAME
    }
  };

  if (EMAILJS_PRIVATE_KEY) {
    payload.accessToken = EMAILJS_PRIVATE_KEY;
  }

  const response = await postJson('https://api.emailjs.com/api/v1.0/email/send', payload);
  if (response.statusCode < 200 || response.statusCode >= 300) {
    const isEmailJsBrowserOnlyBlock =
      response.statusCode === 403 &&
      String(response.body || '').toLowerCase().includes('non-browser');

    if (process.env.NODE_ENV !== 'production' && isEmailJsBrowserOnlyBlock) {
      console.warn(
        'EmailJS OTP send blocked for non-browser app in non-production. Using dev OTP response instead.'
      );
      return;
    }

    throw new Error(`EmailJS failed with ${response.statusCode}: ${response.body || 'No response body'}`);
  }
}

// Routes
app.get('/', (req, res) => {
  res.json({ message: 'GeoTag Backend Server running' });
});

app.post('/api/signup/request-otp', async (req, res) => {
  return res.status(410).json({
    message: 'OTP signup endpoint is disabled. Use /api/signup.'
  });
});

app.post('/api/signup/resend-otp', async (req, res) => {
  return res.status(410).json({
    message: 'OTP signup endpoint is disabled. Use /api/signup.'
  });
});

app.post('/api/signup/verify-otp', async (req, res) => {
  return res.status(410).json({
    message: 'OTP signup endpoint is disabled. Use /api/signup.'
  });
});

app.post('/api/signup', async (req, res) => {
  try {
    const { fullname, email, phone, password } = req.body;

    if (!fullname || !email || !phone || !password) {
      return res.status(400).json({ message: 'All fields are required' });
    }

    const normalizedName = String(fullname).trim();
    const normalizedEmail = String(email).trim().toLowerCase();
    const normalizedPhone = String(phone).trim();
    const plainPassword = String(password);

    if (!isValidEmail(normalizedEmail)) {
      return res.status(400).json({ message: 'Please provide a valid email address' });
    }

    if (plainPassword.length < 6) {
      return res.status(400).json({ message: 'Password must be at least 6 characters long' });
    }

    const existingUser = await User.findOne({ email: normalizedEmail });
    if (existingUser) {
      return res.status(400).json({ message: 'Email already registered' });
    }

    const hashedPassword = await bcrypt.hash(plainPassword, 10);
    const newUser = new User({
      fullname: normalizedName,
      email: normalizedEmail,
      phone: normalizedPhone,
      password: hashedPassword
    });

    await newUser.save();

    return res.status(201).json({
      message: 'Account created successfully',
      user: {
        id: newUser._id,
        fullname: newUser.fullname,
        email: newUser.email,
        phone: newUser.phone
      }
    });
  } catch (error) {
    console.error('Signup error:', error);
    if (error && error.code === 11000) {
      return res.status(400).json({ message: 'Email already registered' });
    }
    return res.status(500).json({ message: 'Server error: ' + error.message });
  }
});

app.post('/api/login', async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ message: 'Email and password are required' });
    }

    const normalizedEmail = String(email).trim().toLowerCase();
    const user = await User.findOne({ email: normalizedEmail });
    if (!user) {
      return res.status(401).json({ message: 'User not registered' });
    }

    const isPasswordValid = await bcrypt.compare(password, user.password);
    if (!isPasswordValid) {
      return res.status(401).json({ message: 'Invalid password' });
    }

    return res.status(200).json({
      message: 'Login successful',
      user: {
        id: user._id,
        fullname: user.fullname,
        email: user.email,
        phone: user.phone
      }
    });
  } catch (error) {
    console.error('Login error:', error);
    return res.status(500).json({ message: 'Server error: ' + error.message });
  }
});

app.get('/api/users/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const user = await User.findById(id, {
      fullname: 1,
      email: 1,
      phone: 1,
      createdAt: 1
    });

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    return res.status(200).json({
      user: {
        id: user._id,
        fullname: user.fullname,
        email: user.email,
        phone: user.phone,
        createdAt: user.createdAt
      }
    });
  } catch (error) {
    console.error('User fetch error:', error);
    return res.status(500).json({ message: 'Server error: ' + error.message });
  }
});

app.patch('/api/users/:id/profile', async (req, res) => {
  try {
    const { id } = req.params;
    const { email, phone, currentPassword, newPassword } = req.body;

    const hasEmailUpdate = email !== undefined;
    const hasPhoneUpdate = phone !== undefined;
    const hasPasswordUpdate = Boolean(newPassword);

    if (!hasEmailUpdate && !hasPhoneUpdate && !hasPasswordUpdate) {
      return res.status(400).json({ message: 'No profile changes provided' });
    }

    const user = await User.findById(id);
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    let didEmailChange = false;

    if (hasEmailUpdate) {
      const normalizedEmail = String(email).trim().toLowerCase();
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

      if (!emailRegex.test(normalizedEmail)) {
        return res.status(400).json({ message: 'Please provide a valid email address' });
      }

      if (normalizedEmail !== String(user.email).toLowerCase()) {
        const existingUser = await User.findOne({
          email: normalizedEmail,
          _id: { $ne: user._id }
        });

        if (existingUser) {
          return res.status(400).json({ message: 'Email already registered' });
        }
        user.email = normalizedEmail;
        didEmailChange = true;
      }
    }

    if (hasPhoneUpdate) {
      const normalizedPhone = String(phone).trim();
      if (!normalizedPhone) {
        return res.status(400).json({ message: 'Mobile number is required' });
      }
      user.phone = normalizedPhone;
    }

    if (hasPasswordUpdate) {
      const nextPassword = String(newPassword);
      if (nextPassword.length < 6) {
        return res.status(400).json({ message: 'New password must be at least 6 characters' });
      }

      if (!currentPassword) {
        return res.status(400).json({ message: 'Current password is required to change password' });
      }

      const isPasswordValid = await bcrypt.compare(String(currentPassword), user.password);
      if (!isPasswordValid) {
        return res.status(401).json({ message: 'Current password is incorrect' });
      }

      const salt = await bcrypt.genSalt(10);
      user.password = await bcrypt.hash(nextPassword, salt);
    }

    await user.save();

    if (didEmailChange) {
      await Complaint.updateMany(
        { userId: String(user._id) },
        { $set: { userEmail: user.email } }
      );
    }

    return res.status(200).json({
      message: 'Profile updated successfully',
      user: {
        id: user._id,
        fullname: user.fullname,
        email: user.email,
        phone: user.phone
      }
    });
  } catch (error) {
    console.error('Profile update error:', error);
    return res.status(500).json({ message: 'Server error: ' + error.message });
  }
});

app.post('/api/complaints', async (req, res) => {
  try {
    const {
      type,
      lat,
      lng,
      description,
      photoDataUrl,
      userId,
      userName,
      userEmail
    } = req.body;

    if (!type || !description || lat === undefined || lng === undefined || !userId) {
      return res.status(400).json({ message: 'type, description, location and userId are required' });
    }

    if (photoDataUrl && !photoDataUrl.startsWith('data:image/')) {
      return res.status(400).json({ message: 'Invalid photo format' });
    }

    if (photoDataUrl && photoDataUrl.length > 7 * 1024 * 1024) {
      return res.status(400).json({ message: 'Photo is too large. Please upload a smaller image.' });
    }

    const normalizedType = normalizeIssueType(type);
    const numericLat = Number(lat);
    const numericLng = Number(lng);

    if (!normalizedType) {
      return res.status(400).json({ message: 'Invalid complaint type' });
    }

    if (!Number.isFinite(numericLat) || !Number.isFinite(numericLng)) {
      return res.status(400).json({ message: 'Invalid location coordinates' });
    }

    const reporterEmail = await resolveReporterEmail(userEmail, userId);
    const bounds = buildBoundingBox(numericLat, numericLng, DUPLICATE_RADIUS_METERS);

    const nearbyComplaints = await Complaint.find({
      type: normalizedType,
      status: { $ne: 'Resolved' },
      lat: { $gte: bounds.minLat, $lte: bounds.maxLat },
      lng: { $gte: bounds.minLng, $lte: bounds.maxLng }
    }).sort({ createdAt: -1 }).limit(50);

    let bestMatch = null;
    nearbyComplaints.forEach((item) => {
      const distanceMeters = haversineDistanceMeters(numericLat, numericLng, item.lat, item.lng);
      if (distanceMeters > DUPLICATE_RADIUS_METERS) return;

      if (!bestMatch || distanceMeters < bestMatch.distanceMeters) {
        bestMatch = { complaint: item, distanceMeters };
      }
    });

    if (bestMatch) {
      const original = bestMatch.complaint;
      const originalEmail = String(original.userEmail || '').toLowerCase();
      const existingSupporters = new Set(
        (original.supporterEmails || []).map((email) => String(email).toLowerCase())
      );

      const shouldUpvote =
        !!reporterEmail &&
        reporterEmail !== originalEmail &&
        !existingSupporters.has(reporterEmail);

      const updatedOriginal = shouldUpvote
        ? await Complaint.findByIdAndUpdate(
          original._id,
          {
            $inc: { upvotes: 1 },
            $addToSet: { supporterEmails: reporterEmail }
          },
          { new: true }
        )
        : original;

      return res.status(200).json({
        duplicate: true,
        upvoted: shouldUpvote,
        duplicateOf: original._id,
        distanceMeters: Math.round(bestMatch.distanceMeters),
        message: shouldUpvote
          ? 'A similar complaint already exists. Your support was added as an upvote.'
          : 'A similar complaint already exists nearby.',
        complaint: updatedOriginal
      });
    }

    const complaint = new Complaint({
      type: normalizedType,
      lat: numericLat,
      lng: numericLng,
      description,
      photoDataUrl: photoDataUrl || '',
      userId,
      userName: userName || 'Anonymous',
      userEmail: reporterEmail,
      status: 'Pending'
    });

    await complaint.save();

    return res.status(201).json({
      message: 'Complaint submitted successfully',
      complaint
    });
  } catch (error) {
    console.error('Complaint create error:', error);
    return res.status(500).json({ message: 'Server error: ' + error.message });
  }
});

app.get('/api/complaints', async (req, res) => {
  try {
    const { userId } = req.query;

    const filter = {};
    if (userId) {
      filter.userId = userId;
    }

    const complaints = await Complaint.find(filter).sort({ createdAt: -1 }).limit(200);

    return res.status(200).json({ complaints });
  } catch (error) {
    console.error('Complaint fetch error:', error);
    return res.status(500).json({ message: 'Server error: ' + error.message });
  }
});

app.patch('/api/complaints/:id/status', async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;
    const allowedStatuses = ['Pending', 'In Progress', 'Resolved'];

    if (!allowedStatuses.includes(status)) {
      return res.status(400).json({ message: 'Invalid status value' });
    }

    const existingComplaint = await Complaint.findById(id);
    if (!existingComplaint) {
      return res.status(404).json({ message: 'Complaint not found' });
    }

    const previousStatus = existingComplaint.status;
    existingComplaint.status = status;
    await existingComplaint.save();

    let emailSent = false;
    let emailReason = 'NOT_ATTEMPTED';
    const shouldSendResolvedEmail = previousStatus !== 'Resolved' && status === 'Resolved';

    if (shouldSendResolvedEmail) {
      try {
        const emailResult = await sendResolvedComplaintEmail(existingComplaint);
        emailSent = Boolean(emailResult?.sent);
        emailReason = emailResult?.reason || (emailSent ? 'EMAIL_SENT' : 'EMAIL_NOT_SENT');
      } catch (emailError) {
        emailReason = emailError.message || 'EMAIL_SEND_ERROR';
        console.error('Resolved complaint email error:', emailReason);
      }
    } else {
      emailReason = 'STATUS_NOT_TRANSITIONED_TO_RESOLVED';
    }

    return res.status(200).json({
      message: 'Status updated',
      complaint: existingComplaint,
      emailSent,
      emailReason
    });
  } catch (error) {
    console.error('Complaint status update error:', error);
    return res.status(500).json({ message: 'Server error: ' + error.message });
  }
});

app.delete('/api/complaints/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const complaint = await Complaint.findById(id);

    if (!complaint) {
      return res.status(404).json({ message: 'Complaint not found' });
    }

    if (complaint.status !== 'Resolved') {
      return res.status(400).json({ message: 'Only resolved complaints can be deleted' });
    }

    await Complaint.findByIdAndDelete(id);
    return res.status(200).json({ message: 'Complaint deleted successfully' });
  } catch (error) {
    console.error('Complaint delete error:', error);
    return res.status(500).json({ message: 'Server error: ' + error.message });
  }
});

app.get('/api/admin/users-with-complaints', async (req, res) => {
  try {
    const users = await User.find({}, {
      fullname: 1,
      email: 1,
      createdAt: 1
    }).sort({ createdAt: -1 });

    const complaintCounts = await Complaint.aggregate([
      {
        $group: {
          _id: '$userId',
          reports: { $sum: 1 }
        }
      }
    ]);

    const reportsByUserId = new Map(
      complaintCounts.map((item) => [String(item._id), item.reports])
    );

    const usersWithReports = users.map((user) => ({
      id: user._id,
      name: user.fullname,
      email: user.email,
      joined: user.createdAt,
      reports: reportsByUserId.get(String(user._id)) || 0
    }));

    const complaints = await Complaint.find({})
      .sort({ createdAt: -1 })
      .limit(500);

    return res.status(200).json({
      users: usersWithReports,
      complaints
    });
  } catch (error) {
    console.error('Admin dashboard fetch error:', error);
    return res.status(500).json({ message: 'Server error: ' + error.message });
  }
});

async function startServer() {
  const PORT = process.env.PORT || 5000;

  try {
    await mongoose.connect(MONGODB_URI);
    console.log('[OK] Connected to MongoDB');

    app.listen(PORT, () => {
      console.log(`[OK] Server running on http://localhost:${PORT}`);
    });
  } catch (err) {
    console.error('[ERROR] MongoDB connection failed.');
    console.error('[ERROR] Check MONGODB_URI in .env and ensure MongoDB/Atlas is reachable.');
    console.error(err.message);
    process.exit(1);
  }
}

startServer();
