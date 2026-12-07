/**
 * Shared registration fee rounding and whole-rupee helpers used by both the
 * server pricing engine and the admin event form validator.
 */

export function discountPaiseForPercent(baseFeePaise: number, percent: number): number {
	const safeBase = Math.max(0, Math.round(Number(baseFeePaise) || 0));
	const safePercent = Math.max(0, Math.min(100, Number(percent) || 0));
	if (safeBase === 0 || safePercent === 0) return 0;
	return Math.round((safeBase * safePercent) / 100);
}

export function finalPaiseAfterPercentDiscount(baseFeePaise: number, percent: number): number {
	const safeBase = Math.max(0, Math.round(Number(baseFeePaise) || 0));
	return Math.max(0, safeBase - discountPaiseForPercent(safeBase, percent));
}

export function isFractionalRupeePaise(paise: number): boolean {
	return paise > 0 && paise % 100 !== 0;
}
