export class ApiClientError extends Error {
  constructor(message, code, status) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

export async function api(path, opts = {}) {
  const res = await fetch(path, opts);
  const ct = res.headers.get('content-type') || '';
  let data;
  try {
    data = ct.includes('json') ? await res.json() : await res.text();
  } catch (e) {
    data = null;
  }
  if (!res.ok) {
    const err = data && typeof data === 'object' && data.error ? data.error : {};
    throw new ApiClientError(err.message || `HTTP ${res.status}`, err.code || 'http_error', res.status);
  }
  return data;
}
