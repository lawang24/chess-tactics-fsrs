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

describe('local study days', () => {
	it.each([
		[2, 7],
		[9, 31],
		[11, 28]
	])('uses 4 AM after a late review on month %i day %i', (month, day) => {
		const late = new Date(2026, month, day, 22);
		const failed = scheduleReview(createReviewCard(late), 'again', {
			reviewedAt: late
		}).card;
		const learning = scheduleReview(failed, 'good', {
			reviewedAt: failed.due
		}).card;
		const review = scheduleReview(learning, 'good', {
			reviewedAt: learning.due
		}).card;
		expect(review.scheduled_days).toBe(1);
		expect(review.due).toEqual(new Date(2026, month, day + 1, 4));
		const morning = new Date(2026, month, day + 1, 10);
		const result = scheduleReview(review, 'good', { reviewedAt: morning });
		expect(result.card.elapsed_days).toBe(1);
		expect(result.log.due).toEqual(learning.due);
		expect(result.card.last_review).toEqual(morning);
		expect(result.card.due).toEqual(
			new Date(2026, month, day + 1 + result.card.scheduled_days, 4)
		);
	});
	it('keeps overnight practice on the previous study day and preserves minute delays', () => {
		const late = new Date(2026, 11, 28, 23, 59);
		const failed = scheduleReview(createReviewCard(late), 'again', {
			reviewedAt: late
		}).card;
		const before = new Date(2026, 11, 29, 3, 55);
		const learning = scheduleReview(failed, 'good', {
			reviewedAt: before
		}).card;
		expect(learning.elapsed_days).toBe(0);
		expect(learning.due).toEqual(new Date(2026, 11, 29, 4, 5));
		const review = scheduleReview(learning, 'good', {
			reviewedAt: learning.due
		}).card;
		expect(review.elapsed_days).toBe(1);
	});
});
