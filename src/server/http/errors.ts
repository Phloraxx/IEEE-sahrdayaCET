/**
 * Shared HTTP application error type and guard helper for server modules.
 */

export class AppError extends Error {
	status: number;
	code: string;

	constructor(status: number, code: string, message: string) {
		super(message);
		this.name = "AppError";
		this.status = status;
		this.code = code;
	}
}

/** Backwards-compatible alias for workspace modules importing `WorkspaceError`. */
export const WorkspaceError = AppError;

export function fail(status: number, code: string, message: string): never {
	throw new AppError(status, code, message);
}
