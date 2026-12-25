import { openDB } from 'idb';
import type { Deck } from './local';
import { disconnect } from './lichess';

export async function browserDeck(account: string): Promise<Deck | undefined> {
	if (
		!indexedDB.databases ||
		!(await indexedDB.databases()).some(
			(db) => db.name === 'chess-tactics-local'
		)
	)
		return;
	const db = await openDB('chess-tactics-local');
	try {
		return await db.get('decks', account);
	} finally {
		db.close();
	}
}

async function request(token: string, patch?: Deck) {
	const response = await fetch('/api/deck', {
		method: patch ? 'PATCH' : 'GET',
		headers: {
			Authorization: 'Bearer ' + token,
			'Content-Type': 'application/json'
		},
		body: patch ? JSON.stringify(patch) : undefined
	});
	if (response.status === 401) {
		disconnect();
		throw new Error('Lichess permission expired. Please reconnect.');
	}
	if (response.status === 429)
		throw new Error('Lichess is busy. Wait a minute before trying again.');
	if (!response.ok) {
		const body = await response.json().catch(() => null);
		throw new Error(body?.error ?? 'Could not reach your deck. Try again.');
	}
	return response.json();
}

export async function load(token: string): Promise<Deck> {
	return request(token);
}

export async function save(
	token: string,
	previous: Deck,
	next: Deck
): Promise<Deck> {
	// Deck operations preserve the object identity of unchanged cards.
	const unchanged = new Set(previous.cards);
	const cards = next.cards.filter((card) => !unchanged.has(card));
	const { revision } = await request(token, { ...next, cards });
	return { ...next, revision };
}
