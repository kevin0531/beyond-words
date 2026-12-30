import { useMemo } from 'react';
import { LobbyScreen } from './components/LobbyScreen';
import { RitualScreen } from './components/RitualScreen';
import { SummaryScreen } from './components/SummaryScreen';
import { TableScreen } from './components/TableScreen';
import { normalizeRoomCode } from './sync/transport';
import { useGameSession } from './sync/useGameSession';

export default function App() {
  const session = useGameSession();

  const initialJoinCode = useMemo(() => {
    if (typeof window === 'undefined') return '';
    const params = new URLSearchParams(window.location.search);
    const raw = params.get('room');
    return raw ? normalizeRoomCode(raw) : '';
  }, []);

  if (session.state.phase === 'ritual') {
    return (
      <RitualScreen
        canAdvance={session.mode === 'local' || session.mode === 'host'}
        onComplete={() => session.dispatch({ type: 'COMPLETE_RITUAL' })}
      />
    );
  }

  if (session.state.phase === 'table') {
    return (
      <TableScreen
        state={session.state}
        mode={session.mode}
        roomCode={session.roomCode}
        syncStatus={session.syncStatus}
        syncDetail={session.syncDetail}
        localPlayerId={session.localPlayerId}
        canControlTurn={session.canControlTurn}
        dispatch={session.dispatch}
        onConvertToLocal={session.convertToLocalMode}
        onLeaveSession={session.leaveSession}
      />
    );
  }

  if (session.state.phase === 'summary') {
    return (
      <SummaryScreen
        state={session.state}
        onReturnHome={session.leaveSession}
      />
    );
  }

  return (
    <LobbyScreen
      state={session.state}
      mode={session.mode}
      roomCode={session.roomCode}
      syncStatus={session.syncStatus}
      syncDetail={session.syncDetail}
      savedSession={session.savedSession}
      initialJoinCode={initialJoinCode}
      onStartLocal={session.startLocalGame}
      onResumeLocal={session.resumeLocalGame}
      onDiscardSaved={session.discardSavedSession}
      onCreateRoom={session.createSyncRoom}
      onJoinRoom={session.joinSyncRoom}
      onStartRoom={session.startSyncRoomGame}
      onLeaveRoom={session.leaveSession}
      onUpdateSettings={(settings) =>
        session.dispatch({ type: 'UPDATE_SETTINGS', settings })
      }
    />
  );
}
