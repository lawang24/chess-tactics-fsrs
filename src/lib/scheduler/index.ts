import {
	createEmptyCard,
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

export function previewReview(card: FsrsCard, reviewedAt = new Date()) {
	return createScheduler().repeat(card, reviewedAt);
}

export function scheduleReview(
	card: FsrsCard,
	grade: ReviewGrade,
	options: ReviewOptions = {}
) {
	const reviewedAt = options.reviewedAt ?? new Date();
	const scheduler = createScheduler(options.parameters);

	return scheduler.repeat(card, reviewedAt)[reviewRatings[grade]];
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
