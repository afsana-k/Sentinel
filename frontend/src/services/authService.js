import api from './api';

export const authService = {
  register: async (userData) => {
    const response = await api.post('/auth/register', userData);
    if (response.data.token) {
      localStorage.setItem('sentinel-token', response.data.token);
      localStorage.setItem('sentinel-user', JSON.stringify(response.data.user));
    }
    return response.data;
  },

  login: async (credentials) => {
    const response = await api.post('/auth/login', credentials);
    if (response.data.token) {
      localStorage.setItem('sentinel-token', response.data.token);
      localStorage.setItem('sentinel-user', JSON.stringify(response.data.user));
    }
    return response.data;
  },

  logout: async () => {
    try {
      await api.post('/auth/logout');
    } catch (err) {
      console.warn('Logout log error:', err.message);
    }
    localStorage.removeItem('sentinel-token');
    localStorage.removeItem('sentinel-user');
  },

  getCurrentUser: () => {
    const user = localStorage.getItem('sentinel-user');
    return user ? JSON.parse(user) : null;
  },

  isAuthenticated: () => {
    return !!localStorage.getItem('sentinel-token');
  },

  getLoginHistory: async () => {
    const response = await api.get('/auth/login-history');
    return response.data;
  },
};