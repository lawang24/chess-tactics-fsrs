import {
	createEmptyCard,
	dateDiffInDays,
	forgetting_curve,
	fsrs,
	generatorParameters,
	Rating,
	State,
	type Card,
	type FSRSParameters
} from 'ts-fsrs';

export const reviewRatings = {
	again: Rating.Again,
	hard: Rating.Hard,
	good: Rating.Good,
	easy: Rating.Easy
} as const;

export type ReviewGrade = keyof typeof reviewRatings;
export type FsrsCard = Card;
export type SchedulerParameters = Partial<FSRSParameters>;

export interface PersistedFsrsCard {
	due: string;
	stability: number;
	difficulty: number;
	elapsed_days: number;
	scheduled_days: number;
	learning_steps: number;
	reps: number;
	lapses: number;
	state: State;
	last_review: string | null;
}

export interface ReviewOptions {
	parameters?: SchedulerParameters;
	reviewedAt?: Date;
}

export function createReviewCard(now = new Date()): FsrsCard {
	return createEmptyCard(now);
}

export function createScheduler(parameters?: SchedulerParameters) {
	return fsrs(generatorParameters(parameters));
}

export const studyDayHour = 4;

export function studyDayStart(time: number, days = 0) {
	const local = new Date(time);
	// Move by calendar dates so the boundary stays at 4 AM across DST.
	return new Date(
		local.getFullYear(),
		local.getMonth(),
		local.getDate() + days - (local.getHours() < studyDayHour ? 1 : 0),
		studyDayHour
	).getTime();
}

function studyDate(time: Date) {
	const start = new Date(studyDayStart(time.getTime()));
	return new Date(
		Date.UTC(start.getFullYear(), start.getMonth(), start.getDate())
	);
}

const weights = generatorParameters().w;

export function retrievability(
	stability: number,
	lastReview: number,
	now: number
) {
	// Use the same study-day boundaries as grading, even across DST.
	const days = dateDiffInDays(
		studyDate(new Date(lastReview)),
		studyDate(new Date(now))
	);
	return forgetting_curve(weights, Math.max(0, days), stability);
}

// Derive existing cards' availability without rewriting the saved deck.
export function reviewDue(card: PersistedFsrsCard) {
	if (card.state !== State.Review || card.scheduled_days <= 0)
		return Date.parse(card.due);
	return card.last_review
		? studyDayStart(Date.parse(card.last_review), card.scheduled_days)
		: studyDayStart(Date.parse(card.due));
}

export function previewReview(
	card: FsrsCard,
	reviewedAt = new Date(),
	parameters?: SchedulerParameters
) {
	// ts-fsrs measures days between UTC dates. Adjust only the input copy's
	// previous date so the actual review time and minute steps stay exact.
	let input = card;
	if (card.last_review) {
		const elapsed = dateDiffInDays(
			studyDate(card.last_review),
			studyDate(reviewedAt)
		);
		const previous = new Date(reviewedAt);
		previous.setUTCDate(previous.getUTCDate() - elapsed);
		input = { ...card, last_review: previous };
	}
	const options = createScheduler(parameters).repeat(input, reviewedAt);
	for (const { card: next, log } of options) {
		if (card.last_review) log.due = card.last_review;
		if (next.state === State.Review && next.scheduled_days > 0) {
			next.due = new Date(
				studyDayStart(reviewedAt.getTime(), next.scheduled_days)
			);
		}
	}
	return options;
}

export function scheduleReview(
	card: FsrsCard,
	grade: ReviewGrade,
	options: ReviewOptions = {}
) {
	return previewReview(card, options.reviewedAt, options.parameters)[
		reviewRatings[grade]
	];
}

export function serializeFsrsCard(card: FsrsCard): PersistedFsrsCard {
	return {
		due: card.due.toISOString(),
		stability: card.stability,
		difficulty: card.difficulty,
		elapsed_days: card.elapsed_days,
		scheduled_days: card.scheduled_days,
		learning_steps: card.learning_steps,
		reps: card.reps,
		lapses: card.lapses,
		state: card.state,
		last_review: card.last_review?.toISOString() ?? null
	};
}

export function deserializeFsrsCard(card: PersistedFsrsCard): FsrsCard {
	return {
		due: new Date(card.due),
		stability: card.stability,
		difficulty: card.difficulty,
		elapsed_days: card.elapsed_days,
		scheduled_days: card.scheduled_days,
		learning_steps: card.learning_steps,
		reps: card.reps,
		lapses: card.lapses,
		state: card.state,
		last_review: card.last_review ? new Date(card.last_review) : undefined
	};
}
