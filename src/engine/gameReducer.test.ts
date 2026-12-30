import { describe, expect, it } from 'vitest';
import { DAILY_PHOTO_PROMPTS } from '../data/dailyPhotoPrompts';
import { BUILTIN_DECK, getCardsByTier } from '../data/deck';
import {
  DAILY_RETENTION_DAYS,
  isRecordExpiredOrEmpty,
} from './dailyStorage';
import { ChunkReassembler, encodeForWebRTC } from '../sync/chunking';
import {
  computePasswordVerifier,
  decryptJsonPayload,
  deriveRoomCrypto,
  encryptJsonPayload,
} from '../sync/crypto';
import { sanitizeListedRoom } from '../sync/roomDirectory';
import {
  mergeDailyEntries,
  sanitizeDailyEntry,
  sanitizeGuestAction,
  sanitizeImportedDailyTopic,
} from '../utils/sanitize';
import {
  createInitialGameState,
  gameReducer,
  getAvailableCardsForTier,
  getRoundGateStatus,
  shouldSuggestTierUp,
} from './gameReducer';
import { Player } from '../types/game';

const MOCK_PLAYERS: Player[] = [
  { id: 'p1', name: '小語', color: '#7FB3A8' },
  { id: 'p2', name: '阿凱', color: '#D8B46C' },
  { id: 'p3', name: '安安', color: '#C88A78' },
];

describe('BUILTIN_DECK integrity', () => {
  it('contains 75 original cards across 5 tiers with unique IDs and 2 follow-ups each', () => {
    expect(BUILTIN_DECK.length).toBe(75);
    expect(getCardsByTier('warmup').length).toBe(15);
    expect(getCardsByTier('star1').length).toBe(18);
    expect(getCardsByTier('star2').length).toBe(18);
    expect(getCardsByTier('star3').length).toBe(16);
    expect(getCardsByTier('closing').length).toBe(8);

    const ids = new Set(BUILTIN_DECK.map((c) => c.id));
    expect(ids.size).toBe(75);

    for (const card of BUILTIN_DECK) {
      expect(card.prompt.trim().length).toBeGreaterThan(8);
      expect(card.followUps).toHaveLength(2);
      expect(card.followUps[0].trim().length).toBeGreaterThan(3);
      expect(card.followUps[1].trim().length).toBeGreaterThan(3);
    }
  });

  it('contains 30 unique arm-reach daily photo prompts and 15-day retention with auto-prune for empty topics', () => {
    expect(DAILY_PHOTO_PROMPTS.length).toBe(30);
    expect(DAILY_RETENTION_DAYS).toBe(15);
    const now = Date.now();
    expect(
      isRecordExpiredOrEmpty(
        {
          id: 'empty-1',
          kind: 'photo',
          dateKey: '2026-12-30',
          promptId: 'photo-01',
          prompt: 'test',
          category: 'test',
          createdAt: now,
          expiresAt: now + 86_400_000,
          entries: [],
        },
        now
      )
    ).toBe(true);
    const ids = new Set(DAILY_PHOTO_PROMPTS.map((p) => p.id));
    expect(ids.size).toBe(30);
    for (const p of DAILY_PHOTO_PROMPTS) {
      expect(p.prompt.trim().length).toBeGreaterThan(8);
      expect(p.category.trim().length).toBeGreaterThan(1);
    }
  });
});

describe('gameReducer', () => {
  it('starts in ritual phase when ritualEnabled is true, and transitions to table', () => {
    let state = createInitialGameState();
    state = gameReducer(state, {
      type: 'START_GAME',
      players: MOCK_PLAYERS,
      settings: { ritualEnabled: true },
    });
    expect(state.phase).toBe('ritual');
    expect(state.players).toHaveLength(3);

    state = gameReducer(state, { type: 'COMPLETE_RITUAL' });
    expect(state.phase).toBe('table');
  });

  it('draws and flips a card without duplicates, and swaps without returning the same card', () => {
    let state = createInitialGameState();
    state = gameReducer(state, {
      type: 'START_GAME',
      players: MOCK_PLAYERS,
      settings: { ritualEnabled: false },
    });

    state = gameReducer(state, { type: 'DRAW_CARD', seed: 0 });
    expect(state.activeCard).not.toBeNull();
    expect(state.activeCard?.isFlipped).toBe(false);
    const firstCardId = state.activeCard!.cardId;

    state = gameReducer(state, { type: 'FLIP_CARD', now: 1000 });
    expect(state.activeCard?.isFlipped).toBe(true);
    expect(state.activeCard?.startedAt).toBe(1000);
    expect(state.drawnCardIds).toContain(firstCardId);

    // Swap card should put firstCardId in skipped and draw a distinct card
    state = gameReducer(state, { type: 'SWAP_CARD', seed: 0, now: 2000 });
    expect(state.activeCard?.cardId).not.toBe(firstCardId);
    expect(state.skippedCardIds).toContain(firstCardId);
    expect(state.drawnCardIds).not.toContain(firstCardId);
    expect(state.drawnCardIds).toContain(state.activeCard!.cardId);
  });

  it('delegates answer without breaking normal turn order', () => {
    let state = createInitialGameState();
    state = gameReducer(state, {
      type: 'START_GAME',
      players: MOCK_PLAYERS,
      settings: { ritualEnabled: false },
    });

    state = gameReducer(state, { type: 'FLIP_CARD', now: 1000 });
    expect(state.currentTurnIndex).toBe(0);
    expect(state.activeCard?.answeringPlayerId).toBe('p1');

    state = gameReducer(state, { type: 'DELEGATE_CARD', targetPlayerId: 'p3' });
    expect(state.activeCard?.drawnByPlayerId).toBe('p1');
    expect(state.activeCard?.answeringPlayerId).toBe('p3');

    // Advancing turn still moves from p1 (index 0) to p2 (index 1)
    state = gameReducer(state, { type: 'NEXT_TURN' });
    expect(state.currentTurnIndex).toBe(1);
    expect(state.totalCardsDiscussed).toBe(1);
  });

  it('supports group answer, resonance, follow-up toggle, and saving keepsake cards', () => {
    let state = createInitialGameState();
    state = gameReducer(state, {
      type: 'START_GAME',
      players: MOCK_PLAYERS,
      settings: { ritualEnabled: false },
    });

    state = gameReducer(state, { type: 'FLIP_CARD', now: 1000 });
    const cardId = state.activeCard!.cardId;

    state = gameReducer(state, { type: 'TOGGLE_GROUP_ANSWER' });
    expect(state.activeCard?.isGroupAnswer).toBe(true);

    state = gameReducer(state, { type: 'TOGGLE_FOLLOW_UPS' });
    expect(state.activeCard?.showFollowUps).toBe(true);

    state = gameReducer(state, { type: 'ADD_RESONANCE' });
    state = gameReducer(state, { type: 'ADD_RESONANCE' });
    expect(state.activeCard?.resonanceCount).toBe(2);

    state = gameReducer(state, { type: 'TOGGLE_SAVE_CARD' });
    expect(state.savedCardIds).toContain(cardId);

    state = gameReducer(state, { type: 'TOGGLE_SAVE_CARD' });
    expect(state.savedCardIds).not.toContain(cardId);
  });

  it('gently suggests advancing to next tier after one full round', () => {
    let state = createInitialGameState();
    state = gameReducer(state, {
      type: 'START_GAME',
      players: MOCK_PLAYERS.slice(0, 2),
      settings: { ritualEnabled: false },
    });

    expect(shouldSuggestTierUp(state)).toBeNull();

    // Player 1 completes turn
    state = gameReducer(state, { type: 'FLIP_CARD' });
    state = gameReducer(state, { type: 'NEXT_TURN' });
    expect(shouldSuggestTierUp(state)).toBeNull();

    // Player 2 completes turn -> full round done
    state = gameReducer(state, { type: 'FLIP_CARD' });
    state = gameReducer(state, { type: 'NEXT_TURN' });
    expect(shouldSuggestTierUp(state)).toBe('star1');

    // Accepting tier up moves to star1 and dismisses warmup prompt
    state = gameReducer(state, { type: 'ACCEPT_TIER_UP', nextTier: 'star1' });
    expect(state.currentTier).toBe('star1');
    expect(state.highestTierReached).toBe('star1');
    expect(shouldSuggestTierUp(state)).toBeNull();
  });

  it('adds custom cards and allows resetting a depleted tier deck', () => {
    let state = createInitialGameState();
    state = gameReducer(state, {
      type: 'START_GAME',
      players: MOCK_PLAYERS,
      settings: { ritualEnabled: false },
      initialTier: 'closing',
    });

    state = gameReducer(state, {
      type: 'ADD_CUSTOM_CARD',
      card: {
        tier: 'closing',
        prompt: '今晚最想對身邊的人說的一句悄悄話是什麼？',
        followUps: ['這句話你藏在心裡多久了？', '對方聽完的反應讓你覺得怎麼樣？'],
      },
    });

    expect(getAvailableCardsForTier(state, 'closing')).toHaveLength(9);

    // Exhaust all 9 cards
    for (let i = 0; i < 9; i++) {
      state = gameReducer(state, { type: 'FLIP_CARD' });
      state = gameReducer(state, { type: 'NEXT_TURN' });
    }
    expect(getAvailableCardsForTier(state, 'closing')).toHaveLength(0);

    // Reset tier deck
    state = gameReducer(state, { type: 'RESET_TIER_DECK', tier: 'closing' });
    expect(getAvailableCardsForTier(state, 'closing')).toHaveLength(9);
  });

  it('enforces remoteReplyMode gate: requires every player to reply and confirm read before NEXT_TURN', () => {
    let state = createInitialGameState();
    state = gameReducer(state, {
      type: 'START_GAME',
      players: MOCK_PLAYERS.slice(0, 2),
      settings: { ritualEnabled: false, remoteReplyMode: true },
    });

    state = gameReducer(state, { type: 'FLIP_CARD', now: 1000 });
    expect(getRoundGateStatus(state).canAdvanceTurn).toBe(false);

    // Trying to advance before anyone replies is blocked
    state = gameReducer(state, { type: 'NEXT_TURN' });
    expect(state.currentTurnIndex).toBe(0);
    expect(state.activeCard).not.toBeNull();

    // Player 1 submits reply
    state = gameReducer(state, {
      type: 'SUBMIT_REPLY',
      playerId: 'p1',
      text: '我想去海邊發呆一整天',
      now: 2000,
    });
    expect(getRoundGateStatus(state).allReplied).toBe(false);

    // Premature MARK_ROUND_READ before p2 replies is ignored
    state = gameReducer(state, { type: 'MARK_ROUND_READ', playerId: 'p1' });
    expect(state.activeCard?.readByPlayerIds).toHaveLength(0);

    // Player 2 submits reply -> allReplied becomes true
    state = gameReducer(state, {
      type: 'SUBMIT_REPLY',
      playerId: 'p2',
      text: '我會在家煮一鍋熱湯配電影',
      now: 3000,
    });
    expect(getRoundGateStatus(state).allReplied).toBe(true);
    expect(getRoundGateStatus(state).canAdvanceTurn).toBe(false);

    // Player 1 marks read -> still waiting on Player 2
    state = gameReducer(state, { type: 'MARK_ROUND_READ', playerId: 'p1' });
    expect(getRoundGateStatus(state).allRead).toBe(false);

    // If Player 1 edits reply, read confirmations reset so everyone sees the update
    state = gameReducer(state, {
      type: 'SUBMIT_REPLY',
      playerId: 'p1',
      text: '我想去海邊喝咖啡發呆一整天',
      now: 3500,
    });
    expect(state.activeCard?.readByPlayerIds).toHaveLength(0);

    // Both players mark read -> unlocks NEXT_TURN
    state = gameReducer(state, { type: 'MARK_ROUND_READ', playerId: 'p1' });
    state = gameReducer(state, { type: 'MARK_ROUND_READ', playerId: 'p2' });
    expect(getRoundGateStatus(state).allRead).toBe(true);
    expect(getRoundGateStatus(state).canAdvanceTurn).toBe(true);

    // Now NEXT_TURN succeeds
    state = gameReducer(state, { type: 'NEXT_TURN' });
    expect(state.currentTurnIndex).toBe(1);
    expect(state.activeCard).toBeNull();
    expect(state.totalCardsDiscussed).toBe(1);
  });

  it('clears replies and read confirmations on SWAP_CARD and allows FORCE_NEXT_TURN recovery', () => {
    let state = createInitialGameState();
    state = gameReducer(state, {
      type: 'START_GAME',
      players: MOCK_PLAYERS.slice(0, 2),
      settings: { ritualEnabled: false, remoteReplyMode: true },
    });

    state = gameReducer(state, { type: 'FLIP_CARD', now: 1000 });
    state = gameReducer(state, {
      type: 'SUBMIT_REPLY',
      playerId: 'p1',
      text: '先寫一句',
      now: 2000,
    });
    expect(state.activeCard?.replies).toHaveLength(1);

    // Swapping card clears old replies
    state = gameReducer(state, { type: 'SWAP_CARD', seed: 1, now: 3000 });
    expect(state.activeCard?.replies).toHaveLength(0);
    expect(state.activeCard?.readByPlayerIds).toHaveLength(0);

    // Host force advance works even when gate is incomplete
    state = gameReducer(state, { type: 'FORCE_NEXT_TURN' });
    expect(state.currentTurnIndex).toBe(1);
    expect(state.activeCard).toBeNull();
  });

  it('enables avoidAudioPrompts by default and filters audio/music prompts until disabled', () => {
    const audioCardsInWarmup = getCardsByTier('warmup').filter(
      (c) => c.audioRelated
    );
    expect(audioCardsInWarmup.length).toBeGreaterThan(0);

    let state = createInitialGameState();
    expect(state.settings.avoidAudioPrompts).toBe(true);

    state = gameReducer(state, {
      type: 'START_GAME',
      players: MOCK_PLAYERS.slice(0, 2),
      settings: { ritualEnabled: false },
    });

    const available = getAvailableCardsForTier(state, 'warmup');
    expect(available.every((c) => !c.audioRelated)).toBe(true);
    expect(available.length).toBe(
      getCardsByTier('warmup').length - audioCardsInWarmup.length
    );

    // Drawing all remaining warmup cards never produces an audioRelated card
    for (let i = 0; i < available.length; i++) {
      state = gameReducer(state, { type: 'FLIP_CARD', now: 1000 + i });
      const drawn = BUILTIN_DECK.find((c) => c.id === state.activeCard?.cardId);
      expect(drawn?.audioRelated).toBe(false);
      state = gameReducer(state, { type: 'NEXT_TURN' });
    }

    // Disabling avoidAudioPrompts makes the audio-related cards available again
    state = gameReducer(state, {
      type: 'UPDATE_SETTINGS',
      settings: { avoidAudioPrompts: false },
    });
    expect(getAvailableCardsForTier(state, 'warmup')).toHaveLength(
      audioCardsInWarmup.length
    );
  });

  it('allows photo-only or text+photo replies in remoteReplyMode', () => {
    let state = createInitialGameState();
    state = gameReducer(state, {
      type: 'START_GAME',
      players: MOCK_PLAYERS.slice(0, 2),
      settings: { ritualEnabled: false, remoteReplyMode: true },
    });

    state = gameReducer(state, { type: 'FLIP_CARD', now: 1000 });
    state = gameReducer(state, {
      type: 'SUBMIT_REPLY',
      playerId: 'p1',
      text: '',
      photos: ['data:image/jpeg;base64,fakePhoto1'],
      now: 2000,
    });

    expect(state.activeCard?.replies).toHaveLength(1);
    expect(state.activeCard?.replies[0].photos).toEqual([
      'data:image/jpeg;base64,fakePhoto1',
    ]);
  });
});

describe('security sanitization', () => {
  it('blocks unsafe photo URLs and spoofed or host-only guest actions', () => {
    expect(
      sanitizeGuestAction({ type: 'REPLACE_STATE', state: {} }, 'guest-1')
    ).toBeNull();
    expect(
      sanitizeGuestAction(
        { type: 'SUBMIT_REPLY', playerId: 'someone-else', text: 'hi' },
        'guest-1'
      )
    ).toBeNull();

    const cleanReply = sanitizeGuestAction(
      {
        type: 'SUBMIT_REPLY',
        playerId: 'guest-1',
        text: '正常留言',
        photos: [
          'https://evil.example/tracker.png',
          'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
          'javascript:alert(1)',
          'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
        ],
      },
      'guest-1'
    );
    expect(cleanReply).toEqual({
      type: 'SUBMIT_REPLY',
      playerId: 'guest-1',
      text: '正常留言',
      photos: ['data:image/jpeg;base64,/9j/4AAQSkZJRg=='],
    });
  });

  it('sanitizes imported daily topic JSON and strips invalid photos', () => {
    const imported = sanitizeImportedDailyTopic({
      id: 'daily-2026-12-30',
      kind: 'photo',
      dateKey: '2026-12-30',
      prompt: '拍下手邊的杯子',
      entries: [
        {
          id: 'e1',
          authorName: '小語',
          authorColor: 'red;background:url(evil)',
          text: '我的馬克杯',
          photos: [
            'https://tracker.invalid/p.jpg',
            'data:image/png;base64,iVBORw0KGgo=',
          ],
        },
      ],
    });

    expect(imported).not.toBeNull();
    expect(imported?.entries).toHaveLength(1);
    expect(imported?.entries[0].authorColor).toBe('#7FB3A8');
    expect(imported?.entries[0].photos).toEqual([
      'data:image/png;base64,iVBORw0KGgo=',
    ]);
  });

  it('sanitizes incoming Daily Room WebRTC entries and merges without duplicates', () => {
    const clean = sanitizeDailyEntry({
      id: 'entry-1',
      authorName: '阿凱',
      authorColor: '#D8B46C',
      text: '手邊的馬克杯',
      photos: [
        'https://evil.example/pixel.png',
        'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
      ],
      createdAt: 5000,
    });

    expect(clean).not.toBeNull();
    expect(clean?.photos).toEqual(['data:image/jpeg;base64,/9j/4AAQSkZJRg==']);

    const merged = mergeDailyEntries([clean!], [clean!]);
    expect(merged).toHaveLength(1);
  });

  it('chunks large photo payloads into <= 14 KB WebRTC frames and reassembles out-of-order', () => {
    const bigPhoto = `data:image/jpeg;base64,${'A'.repeat(90_000)}`;
    const payload = {
      type: 'DAILY_TOPIC_SYNC',
      topic: { id: 'daily-1', entries: [{ id: 'e1', photos: [bigPhoto] }] },
    };

    const frames = encodeForWebRTC(payload);
    expect(frames.length).toBeGreaterThan(5);

    const reassembler = new ChunkReassembler();
    // Feed in reverse order to ensure out-of-order reassembly works
    let result: unknown = null;
    for (const frame of [...frames].reverse()) {
      result = reassembler.receive(frame);
    }
    expect(result).toEqual(payload);
  });

  it('encrypts and decrypts daily photo entries end-to-end with AES-256-GCM', async () => {
    const roomA = await deriveRoomCrypto('ZGHF5A');
    const roomB = await deriveRoomCrypto('zghf5a');
    const otherRoom = await deriveRoomCrypto('XXXXXX');

    expect(roomA.topicNamespace).toBe(roomB.topicNamespace);
    expect(roomA.topicNamespace).not.toBe(otherRoom.topicNamespace);

    const sampleEntry = {
      id: 'entry-e2ee-1',
      authorName: '小凱',
      text: '剛拍下的晚餐照片',
      photos: [`data:image/jpeg;base64,${'B'.repeat(40_000)}`],
    };

    const ciphertext = await encryptJsonPayload(roomA, sampleEntry);
    expect(ciphertext).not.toContain('小凱');
    expect(ciphertext).not.toContain('BBBBBB');

    const decryptedByRoomB = await decryptJsonPayload(roomB, ciphertext);
    expect(decryptedByRoomB).toEqual(sampleEntry);

    const decryptedByWrongRoom = await decryptJsonPayload(otherRoom, ciphertext);
    expect(decryptedByWrongRoom).toBeNull();
  });

  it('derives distinct E2EE keys and verifiers for password-protected rooms and sanitizes directory listings', async () => {
    const hostLocked = await deriveRoomCrypto('K7M9P2', 'secret88');
    const guestRightPass = await deriveRoomCrypto('K7M9P2', 'secret88');
    const guestWrongPass = await deriveRoomCrypto('K7M9P2', 'wrong00');

    expect(hostLocked.topicNamespace).toBe(guestWrongPass.topicNamespace);
    expect(hostLocked.passCheck).toBe(
      await computePasswordVerifier('K7M9P2', 'secret88')
    );
    expect(hostLocked.passCheck).not.toBe(guestWrongPass.passCheck);

    const ct = await encryptJsonPayload(hostLocked, { msg: '私密照片' });
    expect(await decryptJsonPayload(guestRightPass, ct)).toEqual({
      msg: '私密照片',
    });
    expect(await decryptJsonPayload(guestWrongPass, ct)).toBeNull();

    const listing = sanitizeListedRoom({
      roomCode: 'k7m9p2',
      hostName: '小凱',
      kind: 'photo',
      category: '手邊飲品',
      hasPassword: true,
      passCheck: hostLocked.passCheck,
      peerCount: 2,
    });
    expect(listing?.roomCode).toBe('K7M9P2');
    expect(listing?.hasPassword).toBe(true);
    expect(listing?.passCheck).toBe(hostLocked.passCheck);
  });
});
