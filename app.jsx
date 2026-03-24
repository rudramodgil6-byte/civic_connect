import React, { useState, useEffect } from 'react';
import { MapContainer, TileLayer, Marker, Popup, useMap } from 'react-leaflet';
import { Camera, MapPin, Send, LogOut, Clock } from 'lucide-react';
import 'leaflet/dist/leaflet.css';
import './dashboard.css';
import * as tmImage from '@teachablemachine/image';

// --- Fix for Leaflet Default Icon Issue in React ---
import L from 'leaflet';
import icon from 'leaflet/dist/images/marker-icon.png';
import iconShadow from 'leaflet/dist/images/marker-shadow.png';

const API_BASE_URL = 'http://localhost:5000';
const SESSION_ACTIVE_KEY = 'sessionActive';

const defaultCenter = [28.6139, 77.2090];
const TM_MODEL_URL = '/tm-my-image-model/model.json';
const TM_METADATA_URL = '/tm-my-image-model/metadata.json';

const DefaultIcon = L.icon({
  iconUrl: icon,
  shadowUrl: iconShadow,
  iconSize: [25, 41],
  iconAnchor: [12, 41]
});

L.Marker.prototype.options.icon = DefaultIcon;

function normalizeIssueType(value = '') {
  const normalized = value.trim().toLowerCase().replace(/\s+/g, ' ');

  if (!normalized || normalized === 'neutral') return '';
  if (normalized === 'pothole' || normalized === 'potholes') return 'Pothole';
  if (normalized === 'garbage' || normalized === 'street garbage') return 'Garbage';
  if (normalized === 'street light' || normalized === 'street lights') return 'Street Light';
  if (normalized === 'water leak' || normalized === 'water leaks') return 'Water Leak';
  if (normalized === 'light shortage' || normalized === 'light shortages') return 'Light Shortage';

  return value.trim();
}

function normalizeReport(report) {
  const normalizedType = normalizeIssueType(report.type);

  return {
    id: report._id || report.id,
    type: normalizedType || (report.type || '').toString().trim(),
    lat: Number(report.lat),
    lng: Number(report.lng),
    status: report.status || 'Pending',
    description: report.description || '',
    photoDataUrl: report.photoDataUrl || '',
    upvotes: Number(report.upvotes || 0),
    createdAt: report.createdAt || new Date().toISOString()
  };
}

function decodeUserFromUrlParam(rawValue) {
  if (!rawValue) return null;

  // 1) If it's already URI-encoded JSON, decode directly.
  try {
    const decoded = decodeURIComponent(rawValue);
    if (decoded.trim().startsWith('{')) return decoded;
  } catch (_) {
    // ignore and try base64 paths
  }

  // 2) Try base64url/base64 payload.
  try {
    let normalized = rawValue.trim().replace(/ /g, '+').replace(/-/g, '+').replace(/_/g, '/');
    const remainder = normalized.length % 4;
    if (remainder) normalized += '='.repeat(4 - remainder);

    const b64Decoded = atob(normalized);
    try {
      return decodeURIComponent(b64Decoded);
    } catch (_) {
      return b64Decoded;
    }
  } catch (_) {
    return null;
  }
}

function RecenterMap({ center }) {
  const map = useMap();

  useEffect(() => {
    if (!center || center.length !== 2) return;
    map.setView(center, map.getZoom(), { animate: true });
  }, [center, map]);

  return null;
}

function getStatusBucket(status = '') {
  const normalized = status.trim().toLowerCase();
  if (normalized === 'resolved') return 'resolved';
  if (normalized === 'active' || normalized === 'in progress' || normalized === 'in-progress') return 'inProgress';
  return 'inProgress';
}

function App() {
  const [activeTab, setActiveTab] = useState('report');
  const [reports, setReports] = useState([]);
  const [carouselIndex, setCarouselIndex] = useState(0);

  const [location, setLocation] = useState({ lat: null, lng: null });
  const [issueType, setIssueType] = useState('Pothole');
  const [description, setDescription] = useState('');
  const [isLocating, setIsLocating] = useState(false);
  const [user, setUser] = useState(null);
  const [photoDataUrl, setPhotoDataUrl] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isLoadingReports, setIsLoadingReports] = useState(false);
  const [tmModel, setTmModel] = useState(null);
  const [modelLabels, setModelLabels] = useState([]);
  const [isModelLoading, setIsModelLoading] = useState(false);
  const [modelError, setModelError] = useState('');
  const [autoPrediction, setAutoPrediction] = useState(null);
  const [isClassifying, setIsClassifying] = useState(false);
  const [classificationError, setClassificationError] = useState('');
  const currentUserId = user?.id || user?._id || user?.email || '';
  const mapCenter = location.lat && location.lng
    ? [location.lat, location.lng]
    : reports.length > 0
      ? [reports[0].lat, reports[0].lng]
      : defaultCenter;
  const knownIssueTypes = ['Pothole', 'Garbage', 'Street Light', 'Water Leak', 'Light Shortage'];
  const modelIssueTypes = Array.isArray(modelLabels)
    ? modelLabels.map((label) => normalizeIssueType(label)).filter(Boolean)
    : [];
  const issueTypes = Array.from(new Set([...knownIssueTypes, ...modelIssueTypes]));
  const reportTypes = Array.from(new Set(reports.map((report) => report.type))).filter(Boolean);
  const allIssueTypes = Array.from(new Set([...issueTypes, ...reportTypes]));

  useEffect(() => {
    let storedUser = localStorage.getItem('user');
    let isLoggedIn = localStorage.getItem('isLoggedIn');
    let hasActiveSession = sessionStorage.getItem(SESSION_ACTIVE_KEY) === 'true';
    const urlParams = new URLSearchParams(window.location.search);
    const encodedUserFromUrl = urlParams.get('user');
    const loggedInFromUrl = urlParams.get('loggedIn');

    if ((!storedUser || !isLoggedIn || !hasActiveSession) && encodedUserFromUrl && loggedInFromUrl === 'true') {
      try {
        const decodedUser = decodeUserFromUrlParam(encodedUserFromUrl);
        if (!decodedUser) throw new Error('Invalid user payload');
        localStorage.setItem('user', decodedUser);
        localStorage.setItem('isLoggedIn', 'true');
        sessionStorage.setItem(SESSION_ACTIVE_KEY, 'true');
        storedUser = decodedUser;
        isLoggedIn = 'true';
        hasActiveSession = true;
        window.history.replaceState({}, '', window.location.pathname);
      } catch (err) {
        console.error('Failed to decode user from URL:', err);
      }
    }

    if (!storedUser || !isLoggedIn || !hasActiveSession) {
      localStorage.removeItem('user');
      localStorage.removeItem('isLoggedIn');
      localStorage.removeItem('isAdmin');
      sessionStorage.removeItem(SESSION_ACTIVE_KEY);
      window.location.href = 'frontpage.html';
      return;
    }

    try {
      setUser(JSON.parse(storedUser));
      sessionStorage.setItem(SESSION_ACTIVE_KEY, 'true');
    } catch (err) {
      console.error('Failed to parse user from localStorage:', err);
      localStorage.removeItem('user');
      localStorage.removeItem('isLoggedIn');
      localStorage.removeItem('isAdmin');
      sessionStorage.removeItem(SESSION_ACTIVE_KEY);
      window.location.href = 'frontpage.html';
    }
  }, []);

  useEffect(() => {
    let isMounted = true;

    const loadModel = async () => {
      setIsModelLoading(true);
      setModelError('');

      try {
        const model = await tmImage.load(TM_MODEL_URL, TM_METADATA_URL);
        if (!isMounted) return;
        setTmModel(model);

        if (typeof model.getClassLabels === 'function') {
          const labels = model.getClassLabels() || [];
          setModelLabels(labels);
        }
      } catch (error) {
        if (!isMounted) return;
        console.error('Failed to load image model:', error);
        setModelError('Auto-categorization is unavailable right now.');
      } finally {
        if (isMounted) setIsModelLoading(false);
      }
    };

    loadModel();

    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    async function loadComplaints() {
      setIsLoadingReports(true);
      try {
        const query = currentUserId ? `?userId=${encodeURIComponent(currentUserId)}` : '';
        const response = await fetch(`${API_BASE_URL}/api/complaints${query}`);
        const data = await response.json();

        if (!response.ok) {
          throw new Error(data.message || 'Failed to load complaints');
        }

        const normalized = (data.complaints || []).map(normalizeReport);
        setReports(normalized);
      } catch (error) {
        console.error('Load complaints error:', error);
        alert(`Could not load complaints: ${error.message}`);
      } finally {
        setIsLoadingReports(false);
      }
    }

    loadComplaints();
  }, [currentUserId]);

  useEffect(() => {
    if (!tmModel || !photoDataUrl) return;

    let isCancelled = false;
    setIsClassifying(true);
    setClassificationError('');
    setAutoPrediction(null);

    const image = new Image();
    image.onload = async () => {
      try {
        const predictions = await tmModel.predict(image);
        if (isCancelled) return;
        if (Array.isArray(predictions) && predictions.length > 0) {
          const best = predictions.reduce((top, next) =>
            next.probability > top.probability ? next : top
          );
          const normalizedPrediction = normalizeIssueType(best.className || '');

          if (normalizedPrediction) {
            setAutoPrediction({
              label: normalizedPrediction,
              probability: best.probability
            });
            setIssueType(normalizedPrediction);
          } else {
            setAutoPrediction(null);
          }
        }
      } catch (error) {
        if (!isCancelled) {
          console.error('Image classification failed:', error);
          setClassificationError('Could not analyze this image.');
        }
      } finally {
        if (!isCancelled) setIsClassifying(false);
      }
    };
    image.onerror = () => {
      if (!isCancelled) {
        setClassificationError('Could not load the image for analysis.');
        setIsClassifying(false);
      }
    };
    image.src = photoDataUrl;

    return () => {
      isCancelled = true;
    };
  }, [tmModel, photoDataUrl]);

  const buildStats = (items) => {
    let resolved = 0;
    let inProgress = 0;

    items.forEach((item) => {
      if (getStatusBucket(item.status) === 'resolved') resolved += 1;
      else inProgress += 1;
    });

    return {
      total: items.length,
      resolved,
      inProgress
    };
  };

  const overallStats = buildStats(reports);
  const carouselSlides = [
    {
      title: 'Overall Complaints',
      category: 'All Categories',
      ...overallStats
    },
    ...allIssueTypes.map((type) => {
      const typeReports = reports.filter((report) => report.type === type);
      return {
        title: `${type} Complaints`,
        category: type,
        ...buildStats(typeReports)
      };
    })
  ];

  useEffect(() => {
    if (carouselSlides.length === 0) return;

    setCarouselIndex((prev) => (prev >= carouselSlides.length ? 0 : prev));
    const intervalId = setInterval(() => {
      setCarouselIndex((prev) => (prev + 1) % carouselSlides.length);
    }, 3500);

    return () => clearInterval(intervalId);
  }, [carouselSlides.length]);

  const handleGetLocation = () => {
    setIsLocating(true);
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          setLocation({
            lat: position.coords.latitude,
            lng: position.coords.longitude
          });
          setIsLocating(false);
        },
        () => {
          alert('Could not get location. Please enable GPS.');
          setIsLocating(false);
        }
      );
    } else {
      alert('Geolocation is not supported in this browser.');
      setIsLocating(false);
    }
  };

  const handlePhotoChange = (event) => {
    const file = event.target.files?.[0];

    if (!file) {
      setPhotoDataUrl('');
      setAutoPrediction(null);
      setClassificationError('');
      return;
    }

    if (!file.type.startsWith('image/')) {
      alert('Please select a valid image file.');
      event.target.value = '';
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      alert('Image size should be less than 5MB.');
      event.target.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      setPhotoDataUrl(reader.result?.toString() || '');
    };
    reader.onerror = () => {
      alert('Failed to read image file. Please try another image.');
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (!location.lat || !location.lng) {
      alert('Location is required!');
      return;
    }

    if (!description.trim()) {
      alert('Please add a description.');
      return;
    }

    if (!currentUserId) {
      alert('Please login again.');
      window.location.href = 'frontpage.html';
      return;
    }

    setIsSubmitting(true);

    try {
      const response = await fetch(`${API_BASE_URL}/api/complaints`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          type: issueType,
          lat: location.lat,
          lng: location.lng,
          description: description.trim(),
          photoDataUrl,
          userId: currentUserId,
          userName: user.fullname || 'Anonymous',
          userEmail: user?.email || ''
        })
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || 'Failed to submit complaint');
      }

      if (data.duplicate) {
        alert(data.message || 'A similar complaint already exists nearby.');
        window.location.href = '/userdashboard.html';
        return;
      }

      setReports((prev) => [normalizeReport(data.complaint), ...prev]);
      alert('Grievance reported successfully!');
      window.location.href = '/userdashboard.html';
      return;
    } catch (error) {
      console.error('Submit complaint error:', error);
      alert(`Error: ${error.message}`);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleLogout = () => {
    localStorage.removeItem('user');
    localStorage.removeItem('isLoggedIn');
    localStorage.removeItem('isAdmin');
    sessionStorage.removeItem(SESSION_ACTIVE_KEY);
    window.location.href = 'frontpage.html';
  };

  return (
    <div className="dashboard-container">
      <div className="dashboard-header">
        <div className="header-brand">
          <img src="/civicconnect-logo.svg" alt="CivicConnect logo" className="header-logo" />
          <h1><span className="highlight">Citizen Dashboard</span></h1>
        </div>
        <div className="stats-carousel-panel">
          <h2>Complaints Snapshot</h2>
          {carouselSlides.length > 0 && (
            <div className="stats-carousel-card">
              <p className="carousel-category">{carouselSlides[carouselIndex].category}</p>
              <h3>{carouselSlides[carouselIndex].title}</h3>
              <div className="stats-metrics">
                <div className="metric-box">
                  <span>Total Received</span>
                  <strong>{carouselSlides[carouselIndex].total}</strong>
                </div>
                <div className="metric-box">
                  <span>Resolved</span>
                  <strong>{carouselSlides[carouselIndex].resolved}</strong>
                </div>
                <div className="metric-box">
                  <span>In Progress</span>
                  <strong>{carouselSlides[carouselIndex].inProgress}</strong>
                </div>
              </div>
              <div className="carousel-controls">
                <button
                  type="button"
                  onClick={() => setCarouselIndex((prev) => (prev - 1 + carouselSlides.length) % carouselSlides.length)}
                >
                  Prev
                </button>
                <button
                  type="button"
                  onClick={() => setCarouselIndex((prev) => (prev + 1) % carouselSlides.length)}
                >
                  Next
                </button>
              </div>
              <div className="carousel-dots">
                {carouselSlides.map((_, index) => (
                  <button
                    key={`slide-${index}`}
                    type="button"
                    className={index === carouselIndex ? 'active' : ''}
                    onClick={() => setCarouselIndex(index)}
                    aria-label={`Go to slide ${index + 1}`}
                  />
                ))}
              </div>
            </div>
          )}
        </div>
        <div className="user-info">
          {user && (
            <>
              <div>
                <p>Welcome, <strong>{user.fullname}</strong></p>
                <p>{user.email}</p>
              </div>
              <button onClick={handleLogout} className="btn-submit" style={{ padding: '0.5rem 1rem' }}>
                <LogOut size={18} /> Logout
              </button>
            </>
          )}
        </div>
      </div>

      <div className="dashboard-main">
        <div className="tabs-container">
          <button
            onClick={() => setActiveTab('report')}
            className={`tab-button ${activeTab === 'report' ? 'active' : ''}`}
          >
            Report Issue
          </button>
          <button
            onClick={() => setActiveTab('view')}
            className={`tab-button ${activeTab === 'view' ? 'active' : ''}`}
          >
            Live Map ({reports.length})
          </button>
        </div>

        {activeTab === 'report' && (
          <div className="form-card">
              <h2>Report a New Grievance</h2>

              <form onSubmit={handleSubmit}>
                <div className="form-group">
                  <label>Issue Type</label>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '1rem' }}>
                    {issueTypes.map((type) => (
                      <button
                        key={type}
                        type="button"
                        onClick={() => setIssueType(type)}
                        style={{
                          padding: '0.75rem',
                          border: issueType === type ? '2px solid #2563eb' : '2px solid #e2e8f0',
                          background: issueType === type ? '#2563eb' : '#ffffff',
                          color: issueType === type ? '#ffffff' : '#1e293b',
                          borderRadius: '8px',
                          cursor: 'pointer',
                          fontWeight: '600',
                          transition: 'all 0.2s'
                        }}
                      >
                        {type}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="form-group">
                  <label>Location (GPS)</label>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '1rem',
                      padding: '1rem',
                      background: '#eff6ff',
                      border: '1px solid #bfdbfe',
                      borderRadius: '8px'
                    }}
                  >
                    <button type="button" onClick={handleGetLocation} className="btn-location">
                      <MapPin size={18} /> {isLocating ? 'Locating...' : 'Get Location'}
                    </button>
                    <div style={{ fontSize: '0.9rem' }}>
                      {location.lat ? (
                        <span style={{ color: '#10b981', fontWeight: '600' }}>
                          Lat: {location.lat.toFixed(4)}, Lng: {location.lng.toFixed(4)}
                        </span>
                      ) : (
                        <span style={{ color: '#64748b' }}>GPS coordinates required</span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="form-group">
                  <label>Evidence Photo (Upload from PC)</label>
                  <div
                    style={{
                      border: '2px dashed #cbd5e1',
                      borderRadius: '8px',
                      padding: '1rem',
                      background: '#f8fafc'
                    }}
                  >
                    <label htmlFor="photo-upload" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer', fontWeight: '600' }}>
                      <Camera size={18} /> Choose Image
                    </label>
                    <input
                      id="photo-upload"
                      type="file"
                      accept="image/*"
                      onChange={handlePhotoChange}
                      style={{ display: 'block', marginTop: '0.75rem' }}
                    />
                    <p style={{ color: '#64748b', fontSize: '0.85rem', marginTop: '0.5rem' }}>
                      Max size: 5MB
                    </p>
                    {photoDataUrl && (
                      <img
                        src={photoDataUrl}
                        alt="Evidence preview"
                        style={{ marginTop: '0.75rem', maxWidth: '220px', borderRadius: '8px', border: '1px solid #cbd5e1' }}
                      />
                    )}
                    <div style={{ marginTop: '0.75rem', fontSize: '0.85rem', color: '#475569' }}>
                      <strong>Auto category:</strong>{' '}
                      {isModelLoading
                        ? 'Loading model...'
                        : modelError
                        ? modelError
                        : isClassifying
                        ? 'Analyzing image...'
                        : autoPrediction
                        ? `${autoPrediction.label} (${(autoPrediction.probability * 100).toFixed(1)}%)`
                        : 'Upload an image to auto-categorize.'}
                      {classificationError && (
                        <span style={{ display: 'block', color: '#ef4444', marginTop: '0.35rem' }}>
                          {classificationError}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="form-group">
                  <label>Description</label>
                  <textarea
                    placeholder="Describe the issue in detail..."
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    rows="4"
                  />
                </div>

                <button type="submit" className="btn-submit" disabled={isSubmitting}>
                  <Send size={18} style={{ marginRight: '0.5rem' }} /> {isSubmitting ? 'Submitting...' : 'Submit Report'}
                </button>
              </form>
          </div>
        )}

        {activeTab === 'view' && (
          <>
            <div className="map-container">
              <h2>Live Grievance Map</h2>
              <div className="leaflet-container">
                <MapContainer center={mapCenter} zoom={13} scrollWheelZoom>
                  <RecenterMap center={mapCenter} />
                  <TileLayer
                    attribution='&copy; OpenStreetMap contributors'
                    url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                  />

                  {reports.map((report) => (
                    <Marker key={report.id} position={[report.lat, report.lng]}>
                      <Popup>
                        <div style={{ padding: '0.5rem', maxWidth: '240px' }}>
                          <strong style={{ display: 'block', fontSize: '0.95rem' }}>{report.type}</strong>
                          <span className={`status-badge status-${report.status.toLowerCase()}`}>
                            {report.status}
                          </span>
                          <p style={{ fontSize: '0.85rem', marginTop: '0.5rem', color: '#64748b' }}>
                            {report.description}
                          </p>
                          {report.photoDataUrl && (
                            <img
                              src={report.photoDataUrl}
                              alt="Complaint evidence"
                              style={{ width: '100%', marginTop: '0.5rem', borderRadius: '6px', border: '1px solid #cbd5e1' }}
                            />
                          )}
                        </div>
                      </Popup>
                    </Marker>
                  ))}
                </MapContainer>
              </div>
            </div>

            <div className="reports-list">
              <h2>Recent Reports</h2>
              {isLoadingReports ? (
                <div className="empty-state">
                  <h3>Loading...</h3>
                  <p>Please wait while we fetch your complaints.</p>
                </div>
              ) : reports.length === 0 ? (
                <div className="empty-state">
                  <h3>No reports yet</h3>
                  <p>Start reporting issues to help improve your city.</p>
                </div>
              ) : (
                reports.map((report) => (
                  <div key={report.id} className="report-item">
                    <div className="report-header">
                      <div className="report-title">
                        <span className="report-icon">\u2022</span>
                        {report.type}
                      </div>
                      <span className={`status-badge status-${report.status.toLowerCase()}`}>
                        {report.status}
                      </span>
                    </div>
                    <p className="report-description">{report.description}</p>
                    {report.photoDataUrl && (
                      <img
                        src={report.photoDataUrl}
                        alt="Complaint evidence"
                        style={{ width: '100%', maxWidth: '260px', borderRadius: '8px', border: '1px solid #cbd5e1', marginBottom: '0.75rem' }}
                      />
                    )}
                    <div className="report-meta" style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap' }}>
                      <span>Lat: {report.lat.toFixed(4)}</span>
                      <span>Lng: {report.lng.toFixed(4)}</span>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                        <Clock size={14} /> {new Date(report.createdAt).toLocaleString()}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export default App;
