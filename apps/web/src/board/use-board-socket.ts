import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { io } from 'socket.io-client';
import { clientId } from '../api/client';
import { authStore } from '../auth/auth-store';
import { applyBoardEvent, type BoardEvent } from './apply-event';
import type { EventGate } from './event-gate';

export function useBoardSocket(boardId: string, gate: EventGate, onRevoked: () => void): void {
  const client = useQueryClient();
  const revoked = useRef(onRevoked);
  revoked.current = onRevoked;

  useEffect(() => {
    const token = authStore.token();
    const user = authStore.snapshot().user;
    if (!token || !user) return;

    const socket = io({ auth: { token, clientId }, transports: ['websocket'], reconnectionDelayMax: 5000 });
    let first = true;

    const join = () => {
      socket.emit('board:join', { boardId }, (result: { ok: boolean }) => {
        if (!result.ok) revoked.current();
      });
      if (!first) {
        void client.invalidateQueries({ queryKey: ['board', boardId] });
        void client.invalidateQueries({ queryKey: ['column-cards'] });
      }
      first = false;
    };

    socket.on('connect', join);
    socket.on('board:event', (event: BoardEvent) =>
      gate.run(() => applyBoardEvent(client, event, { userId: user.id, onRevoked: () => revoked.current() })),
    );
    socket.on('board:revoked', () => revoked.current());

    return () => {
      socket.close();
    };
  }, [boardId, client, gate]);
}
