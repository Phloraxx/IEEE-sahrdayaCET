/** On in production; `JOBS_ENABLED=1` forces it on for a local/staging probe. */
export function jobsEnabled(): boolean {
	const flag = String(process.env.JOBS_ENABLED ?? "").trim().toLowerCase();
	if (flag === "0" || flag === "false" || flag === "off") return false;
	return process.env.NODE_ENV === "production" || flag === "1" || flag === "true" || flag === "on";
}
