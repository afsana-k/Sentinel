import axios from 'axios';

// On this laptop the backend is at localhost:5000. Opened from a phone or a Cloudflare tunnel,
// "localhost" would mean the visitor's own device, so the API goes through the site's own address
// instead (Vite passes /api on to the backend inside this PC).
function apiBase() {
  const base = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';
  const onThisPc = ['localhost', '127.0.0.1'].includes(window.location.hostname);
  const localApi = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/api\/?$/.test(base);
  return !onThisPc && localApi ? '/api' : base;
}

const api = axios.create({
  baseURL: apiBase(),
  headers: { 'Content-Type': 'application/json' },
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('sentinel-token');
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

// Class demo only: heavy scans join a waiting line. The server answers 202 + a job number, and we ask for the
// result every few seconds, so each page gets the same answer it would get without a line.
const tellLine = (detail) => window.dispatchEvent(new CustomEvent('sentinel-line', { detail }));
async function waitInLine(first) {
  let misses = 0;
  try {
    for (;;) {
      let job;
      try {
        job = (await api.get(`/class/job/${first.data.jobId}`, { timeout: 20000 })).data;
        misses = 0;
      } catch (err) {
        if (err.response?.status === 404 || err.response?.status === 401 || ++misses > 10) throw err;
      }
      if (job?.state === 'done') {
        const res = { ...first, status: job.status, data: job.body };
        if (job.status < 400) return res;
        throw Object.assign(new Error(job.body?.message || 'Scan failed'), { response: res });
      }
      if (job) tellLine({ position: job.position, seconds: job.seconds });
      await new Promise((r) => { setTimeout(r, 3000); });
    }
  } finally {
    tellLine(null);
  }
}

api.interceptors.response.use(
  (res) => (res.status === 202 && res.data?.jobId ? waitInLine(res) : res),
  (err) => {
    if (err.response?.status === 401) {
      localStorage.removeItem('sentinel-token');
      localStorage.removeItem('sentinel-user');
      if (window.location.pathname !== '/login') {
        window.location.href = '/login';
      }
    }
    return Promise.reject(err);
  }
);

export default api;