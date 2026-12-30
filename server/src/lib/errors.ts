/** The frontend translates `code` into English or Kannada. */
export class ApiError extends Error {
  constructor(public status: number, public code: string, message?: string, public fields?: Record<string, string>) { super(message ?? code); }
}
export const notFound = () => new ApiError(404, 'NOT_FOUND', 'Not found');
export const forbidden = () => new ApiError(403, 'FORBIDDEN', 'You do not have access to this');
export const conflict = (code: string, message?: string) => new ApiError(409, code, message);
