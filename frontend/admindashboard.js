const API_BASE_URL = 'http://localhost:5000';
const ADMIN_EMAIL = 'rudramodgil303@gmail.com';
const EMAILJS_CONFIG = window.EMAILJS_CONFIG || {};
const EMAILJS_SERVICE_ID = EMAILJS_CONFIG.SERVICE_ID || '';
const EMAILJS_TEMPLATE_ID = EMAILJS_CONFIG.TEMPLATE_ID || '';
const EMAILJS_PUBLIC_KEY = EMAILJS_CONFIG.PUBLIC_KEY || '';
const EMAILJS_APP_NAME = EMAILJS_CONFIG.APP_NAME || 'GeoTag';

let complaints = [];
let resolvedComplaints = [];
let users = [];
let emailJsInitialized = false;

function enforceAdminAccess() {
    const isAdmin = localStorage.getItem('isAdmin') === 'true';
    const isLoggedIn = localStorage.getItem('isLoggedIn') === 'true';
    const storedUser = localStorage.getItem('user');
    const hasActiveSession = sessionStorage.getItem('sessionActive') === 'true';

    if (!isAdmin || !isLoggedIn || !storedUser || !hasActiveSession) {
        localStorage.removeItem('user');
        localStorage.removeItem('isLoggedIn');
        localStorage.removeItem('isAdmin');
        sessionStorage.removeItem('sessionActive');
        window.location.href = 'frontpage.html';
        return false;
    }

    try {
        const user = JSON.parse(storedUser);
        if (!user || String(user.email || '').toLowerCase() !== ADMIN_EMAIL) {
            localStorage.removeItem('isAdmin');
            window.location.href = 'frontpage.html';
            return false;
        }
    } catch (_) {
        localStorage.removeItem('isAdmin');
        window.location.href = 'frontpage.html';
        return false;
    }

    return true;
}

function formatDate(dateValue) {
    const date = new Date(dateValue);
    if (Number.isNaN(date.getTime())) return '-';
    return date.toLocaleDateString(undefined, {
        year: 'numeric',
        month: 'short',
        day: 'numeric'
    });
}

function complaintDisplayId(item) {
    return `#${String(item._id || item.id || '').slice(-6).toUpperCase() || 'CMP'}`;
}

function isResolvedStatus(status) {
    return String(status || '').trim().toLowerCase() === 'resolved';
}

function initEmailJs() {
    if (emailJsInitialized) return true;
    if (!window.emailjs || !EMAILJS_PUBLIC_KEY) return false;
    window.emailjs.init({ publicKey: EMAILJS_PUBLIC_KEY });
    emailJsInitialized = true;
    return true;
}

function getComplaintRecipientEmail(complaint) {
    const directEmail = String(complaint?.userEmail || '').trim().toLowerCase();
    if (directEmail) return directEmail;

    const userId = String(complaint?.userId || '');
    if (!userId) return '';

    const matchedUser = users.find((u) => String(u.id || '') === userId);
    return String(matchedUser?.email || '').trim().toLowerCase();
}

async function sendResolvedEmailViaFrontend(complaint) {
    if (!initEmailJs() || !EMAILJS_SERVICE_ID || !EMAILJS_TEMPLATE_ID) {
        return { sent: false, reason: 'EMAILJS_FRONTEND_NOT_CONFIGURED' };
    }

    const toEmail = getComplaintRecipientEmail(complaint);
    if (!toEmail) {
        return { sent: false, reason: 'RECIPIENT_EMAIL_NOT_FOUND' };
    }

    const locationText =
        Number.isFinite(Number(complaint.lat)) && Number.isFinite(Number(complaint.lng))
            ? `${Number(complaint.lat).toFixed(4)}, ${Number(complaint.lng).toFixed(4)}`
            : 'your area';
    const complaintTicket =
        String(complaint._id || complaint.id || '')
            ? `#${String(complaint._id || complaint.id || '').slice(-6).toUpperCase()}`
            : 'N/A';

    const templateParams = {
        user_name: complaint.userName || complaint.user || 'Citizen',
        issue_type: complaint.type || 'General',
        location: locationText,
        complaint_id: complaintTicket,
        to_email: toEmail,
        to_name: complaint.userName || complaint.user || 'Citizen',
        complaint_type: complaint.type || 'General',
        complaint_status: 'Resolved',
        resolved_at: new Date().toLocaleString(),
        app_name: EMAILJS_APP_NAME
    };

    await window.emailjs.send(EMAILJS_SERVICE_ID, EMAILJS_TEMPLATE_ID, templateParams);
    return { sent: true, reason: 'EMAIL_SENT_FROM_FRONTEND' };
}

function renderComplaintTableRows(tbodyId, items, options = {}) {
    const { showDeleteAction = false } = options;
    const tbody = document.getElementById(tbodyId);
    if (!tbody) return;

    tbody.innerHTML = '';

    if (!items.length) {
        const emptyCols = showDeleteAction ? 7 : 6;
        tbody.innerHTML = `<tr><td colspan="${emptyCols}" style="text-align:center;color:#64748b;">No complaints found.</td></tr>`;
        return;
    }

    items.forEach(item => {
        const row = document.createElement('tr');
        const statusClass = (item.status || 'Pending').toLowerCase().replace(/\s+/g, '-');
        row.innerHTML = `
            <td style="color: #3b82f6; font-weight: bold;">${complaintDisplayId(item)}</td>
            <td style="font-weight: 500;">${item.userName || item.user || 'Anonymous'}</td>
            <td>
                <strong>${item.type || 'General'}</strong><br>
                <span style="font-size: 0.8rem; color: #64748b;"><i class="fa-solid fa-location-dot"></i> ${Number(item.lat).toFixed(4)}, ${Number(item.lng).toFixed(4)}</span>
            </td>
            <td>${formatDate(item.createdAt || item.date)}</td>
            <td>
                <span style="background:#ecfeff;color:#155e75;padding:4px 10px;border-radius:20px;font-weight:700;">
                    ${Number(item.upvotes) || 0}
                </span>
            </td>
            <td>
                <select 
                    class="status-select status-${statusClass}" 
                    onchange="updateStatus('${item._id || item.id}', this.value, this)"
                >
                    <option value="Pending" ${(item.status || 'Pending') === 'Pending' ? 'selected' : ''}>Pending</option>
                    <option value="In Progress" ${(item.status || 'Pending') === 'In Progress' ? 'selected' : ''}>In Progress</option>
                    <option value="Resolved" ${(item.status || 'Pending') === 'Resolved' ? 'selected' : ''}>Resolved</option>
                </select>
            </td>
            ${showDeleteAction ? `
            <td>
                <button class="btn-delete-complaint" onclick="deleteResolvedComplaint('${item._id || item.id}')">
                    <i class="fa-solid fa-trash"></i> Delete
                </button>
            </td>` : ''}
        `;
        tbody.appendChild(row);
    });
}

function renderComplaints() {
    renderComplaintTableRows('complaints-tbody', complaints, { showDeleteAction: false });
    renderComplaintTableRows('resolved-complaints-tbody', resolvedComplaints, { showDeleteAction: true });

    document.getElementById('stat-total').innerText = String(complaints.length + resolvedComplaints.length);
    const pendingCount = complaints.filter(c => !isResolvedStatus(c.status)).length;
    document.getElementById('stat-pending').innerText = String(pendingCount);
}

async function deleteResolvedComplaint(complaintId) {
    const complaint = resolvedComplaints.find(c => String(c._id || c.id) === String(complaintId));
    if (!complaint) return;

    const confirmed = window.confirm(`Delete complaint ${complaintDisplayId(complaint)} permanently? This action cannot be undone.`);
    if (!confirmed) return;

    const originalResolved = [...resolvedComplaints];
    resolvedComplaints = resolvedComplaints.filter(c => String(c._id || c.id) !== String(complaintId));
    renderComplaints();

    try {
        const response = await fetch(`${API_BASE_URL}/api/complaints/${complaintId}`, {
            method: 'DELETE'
        });
        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.message || 'Failed to delete complaint');
        }
    } catch (error) {
        console.error('Complaint delete error:', error);
        resolvedComplaints = originalResolved;
        renderComplaints();
        alert(`Delete failed: ${error.message}`);
    }
}

function renderUsers() {
    const tbody = document.getElementById('users-tbody');
    if (!tbody) return;

    tbody.innerHTML = '';

    if (!users.length) {
        tbody.innerHTML = '<tr><td colspan="4" style="text-align:center;color:#64748b;">No users found.</td></tr>';
        return;
    }

    users.forEach(user => {
        const row = document.createElement('tr');
        row.innerHTML = `
            <td style="font-family: monospace; color: #64748b;">${String(user.id || '').slice(-8).toUpperCase()}</td>
            <td>
                <strong>${user.name || user.fullname || 'Unknown User'}</strong><br>
                <span style="font-size: 0.85rem; color: #64748b;">${user.email || '-'}</span>
            </td>
            <td>${formatDate(user.joined || user.createdAt)}</td>
            <td><span style="background: #e0f2fe; color: #0369a1; padding: 4px 10px; border-radius: 20px; font-weight: bold;">${Number(user.reports) || 0}</span></td>
        `;
        tbody.appendChild(row);
    });
}

async function loadAdminData() {
    try {
        const response = await fetch(`${API_BASE_URL}/api/admin/users-with-complaints`);
        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.message || 'Failed to load admin data');
        }

        const allComplaints = Array.isArray(data.complaints) ? data.complaints : [];
        complaints = allComplaints.filter(item => !isResolvedStatus(item.status));
        resolvedComplaints = allComplaints.filter(item => isResolvedStatus(item.status));
        users = Array.isArray(data.users) ? data.users : [];
        renderComplaints();
        renderUsers();
    } catch (error) {
        console.error('Admin data load error:', error);
        complaints = [];
        resolvedComplaints = [];
        users = [];
        renderComplaints();
        renderUsers();
        alert('Could not load data from server. Ensure backend is running on http://localhost:5000.');
    }
}

async function updateStatus(complaintId, newStatus, selectElement) {
    const currentComplaint =
        complaints.find(c => String(c._id || c.id) === String(complaintId)) ||
        resolvedComplaints.find(c => String(c._id || c.id) === String(complaintId));
    const previousStatus = currentComplaint?.status || 'Pending';

    if (newStatus === previousStatus) {
        return;
    }

    if (isResolvedStatus(newStatus)) {
        const confirmed = window.confirm('Are you sure you want to mark this complaint as Resolved? This will remove it from the admin dashboard list.');
        if (!confirmed) {
            if (selectElement) selectElement.value = previousStatus;
            return;
        }
    }

    const originalComplaints = [...complaints];
    const originalResolvedComplaints = [...resolvedComplaints];

    const updatedComplaint = currentComplaint ? { ...currentComplaint, status: newStatus } : null;

    if (isResolvedStatus(newStatus)) {
        complaints = complaints.filter(c => String(c._id || c.id) !== String(complaintId));
        resolvedComplaints = resolvedComplaints.filter(c => String(c._id || c.id) !== String(complaintId));
        if (updatedComplaint) resolvedComplaints.unshift(updatedComplaint);
    } else {
        resolvedComplaints = resolvedComplaints.filter(c => String(c._id || c.id) !== String(complaintId));
        complaints = complaints.filter(c => String(c._id || c.id) !== String(complaintId));
        if (updatedComplaint) complaints.unshift(updatedComplaint);
    }
    renderComplaints();

    try {
        const response = await fetch(`${API_BASE_URL}/api/complaints/${complaintId}/status`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status: newStatus })
        });

        const data = await response.json();
        if (!response.ok) {
            throw new Error(data.message || 'Failed to update complaint status');
        }

        if (isResolvedStatus(newStatus) && updatedComplaint) {
            const backendEmailSent = Boolean(data.emailSent);
            const backendReason = String(data.emailReason || '');

            if (!backendEmailSent) {
                try {
                    const fallbackResult = await sendResolvedEmailViaFrontend(updatedComplaint);
                    if (!fallbackResult.sent) {
                        console.warn(`Resolved email not sent. backendReason=${backendReason} frontendReason=${fallbackResult.reason}`);
                    }
                } catch (fallbackError) {
                    console.error('Frontend resolved email send error:', fallbackError);
                }
            }
        }
    } catch (error) {
        console.error('Status update error:', error);
        complaints = originalComplaints;
        resolvedComplaints = originalResolvedComplaints;
        renderComplaints();
        if (selectElement) selectElement.value = previousStatus;
        alert(`Status update failed: ${error.message}`);
    }
}

function switchTab(tabName) {
    document.querySelectorAll('.data-section').forEach(sec => sec.classList.remove('active-section'));
    document.querySelectorAll('.sidebar-nav .nav-btn[data-tab]').forEach(btn => btn.classList.remove('active'));

    if (tabName === 'complaints') {
        document.getElementById('complaints-section').classList.add('active-section');
    } else if (tabName === 'resolved') {
        document.getElementById('resolved-section').classList.add('active-section');
    } else if (tabName === 'users') {
        document.getElementById('users-section').classList.add('active-section');
    }

    const activeButton = document.querySelector(`.sidebar-nav .nav-btn[data-tab="${tabName}"]`);
    if (activeButton) {
        activeButton.classList.add('active');
    }
}

function wireAdminLogout() {
    const logoutLink = document.querySelector('.sidebar-nav .logout');
    if (!logoutLink) return;

    logoutLink.addEventListener('click', function(event) {
        event.preventDefault();
        localStorage.removeItem('user');
        localStorage.removeItem('isLoggedIn');
        localStorage.removeItem('isAdmin');
        sessionStorage.removeItem('sessionActive');
        window.location.href = 'frontpage.html';
    });
}

window.onload = () => {
    if (!enforceAdminAccess()) return;
    wireAdminLogout();
    loadAdminData();
};
