// 呼叫飲食紀錄的 API（和記帳本共用登入）
export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function request(method, url, body, { raw = false, contentType } = {}) {
  const headers = {};
  let payload;
  if (body !== undefined) {
    if (raw) { headers['Content-Type'] = contentType; payload = body; }
    else { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  }
  const res = await fetch(url.startsWith('/api/') ? url : `/api/food${url}`, {
    method, headers, body: payload, credentials: 'same-origin',
  });
  let data = null;
  try { data = await res.json(); } catch { /* 沒有內容 */ }
  if (res.status === 401 && !url.startsWith('/api/login')) {
    if (!location.hash.startsWith('#/login')) location.hash = `#/login?next=${encodeURIComponent(location.hash || '#/')}`;
    throw new ApiError(401, '請先登入');
  }
  if (!res.ok) throw new ApiError(res.status, (data && data.error) || `發生錯誤（${res.status}）`);
  return data;
}

let settingsCache = null;

export const api = {
  get: (url) => request('GET', url),
  post: (url, body) => request('POST', url, body || {}),
  put: (url, body) => request('PUT', url, body || {}),
  del: (url) => request('DELETE', url),
  upload: (url, blob, type) => request('POST', url, blob, { raw: true, contentType: type }),
  text: (url, text) => request('POST', url, text, { raw: true, contentType: 'text/csv' }),

  login: (password) => request('POST', '/api/login', { password }),

  async settings(force = false) {
    if (!settingsCache || force) settingsCache = await request('GET', '/settings');
    return settingsCache;
  },
  async saveSettings(patch) {
    settingsCache = await request('PUT', '/settings', patch);
    return settingsCache;
  },
};
