import { describe, expect, it } from 'vitest';

import {
	createReviewCard,
	deserializeFsrsCard,
	scheduleReview,
	serializeFsrsCard
} from './index';

describe('scheduler persistence helpers', () => {
	it('serializes and deserializes FSRS card state', () => {
		const reviewedAt = new Date('2026-05-10T12:00:00.000Z');
		const card = createReviewCard(reviewedAt);
		const scheduled = scheduleReview(card, 'good', { reviewedAt }).card;
		const persisted = serializeFsrsCard(scheduled);
		const restored = deserializeFsrsCard(persisted);

		expect(persisted.reps).toBe(1);
		expect(persisted.due).toBe(scheduled.due.toISOString());
		expect(restored.reps).toBe(scheduled.reps);
		expect(restored.due.toISOString()).toBe(scheduled.due.toISOString());
		expect(restored.last_review?.toISOString()).toBe(reviewedAt.toISOString());
	});
});
