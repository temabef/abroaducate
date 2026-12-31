/** True once a scholarship's deadline day is over (UTC). The deadline day itself still counts as open. */
export function isDeadlinePassed(deadline: string | null | undefined, today = new Date()): boolean {
	const day = /^\d{4}-\d{2}-\d{2}/.exec(deadline ?? '')?.[0];
	return !!day && day < today.toISOString().slice(0, 10);
}
