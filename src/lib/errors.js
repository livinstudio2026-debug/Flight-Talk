/** Dependency-free so it can be imported from Route Handlers, services and Node scripts alike. */
export class ApiError extends Error {
  constructor(status, message, { details, headers } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.details = details;
    this.headers = headers;
  }
}
