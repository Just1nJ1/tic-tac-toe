#!/usr/bin/env python3
"""WebSocket host for the 3-piece Tic-Tac-Toe game."""

from __future__ import annotations

import argparse
import asyncio
import json
import logging
import uuid
from dataclasses import dataclass
from typing import Dict, List, Literal, Optional, Sequence, Tuple

import websockets
from websockets.server import WebSocketServerProtocol

Player = Literal['X', 'O']


@dataclass
class Piece:
    player: Player
    index: int
    placed_at_turn: int


@dataclass
class GameState:
    board: List[Optional[Piece]]
    turn: Player
    turn_number: int
    pieces_by_player: Dict[Player, List[Piece]]
    winner: Optional[Player]
    is_draw: bool


@dataclass
class ClientSession:
    id: str
    websocket: WebSocketServerProtocol
    name: str = "Player"
    player: Optional[Player] = None


ALL_LINES: Sequence[Tuple[int, int, int]] = (
    (0, 1, 2),
    (3, 4, 5),
    (6, 7, 8),
    (0, 3, 6),
    (1, 4, 7),
    (2, 5, 8),
    (0, 4, 8),
    (2, 4, 6),
)


def create_initial_state() -> GameState:
    return GameState(
        board=[None] * 9,
        turn='X',
        turn_number=1,
        pieces_by_player={
            'X': [],
            'O': [],
        },
        winner=None,
        is_draw=False,
    )


def serialize_piece(piece: Piece) -> Dict[str, object]:
    return {
        'player': piece.player,
        'index': piece.index,
        'placedAtTurn': piece.placed_at_turn,
    }


def serialize_state(state: GameState) -> Dict[str, object]:
    return {
        'board': [serialize_piece(cell) if cell else None for cell in state.board],
        'turn': state.turn,
        'turnNumber': state.turn_number,
        'piecesByPlayer': {
            'X': [serialize_piece(p) for p in state.pieces_by_player['X']],
            'O': [serialize_piece(p) for p in state.pieces_by_player['O']],
        },
        'winner': state.winner,
        'isDraw': state.is_draw,
    }


class TicTacToeServer:
    def __init__(self) -> None:
        self.state = create_initial_state()
        self.clients: Dict[str, ClientSession] = {}
        self.lock = asyncio.Lock()

    async def handle(self, websocket: WebSocketServerProtocol) -> None:
        client_id = uuid.uuid4().hex
        session = ClientSession(id=client_id, websocket=websocket)
        async with self.lock:
            self.clients[client_id] = session
            players_payload = self._build_players_payload()
        await self._send_info(session, "Connected. Send a join message to enter the game.")
        await self._broadcast(players_payload)

        try:
            async for raw in websocket:
                try:
                    data = json.loads(raw)
                except json.JSONDecodeError:
                    await self._send_error(session, "Invalid JSON payload.")
                    continue
                msg_type = data.get('type')
                if msg_type == 'join':
                    await self._handle_join(session, data)
                elif msg_type == 'make_move':
                    await self._handle_move(session, data)
                elif msg_type == 'reset':
                    await self._handle_reset(session)
                else:
                    await self._send_error(session, f"Unknown message type: {msg_type}")
        except websockets.ConnectionClosed:
            pass
        finally:
            await self._unregister(session)

    async def _handle_join(self, session: ClientSession, payload: Dict[str, object]) -> None:
        name = self._sanitize_name(str(payload.get('name', 'Player')))
        async with self.lock:
            session.name = name
            assigned = False
            if session.player is None:
                assigned = self._assign_slot_if_available(session)
            welcome_payload = self._build_welcome_payload(session)
            players_payload = self._build_players_payload()
        await self._safe_send(session, welcome_payload)
        await self._broadcast(players_payload)
        if assigned:
            await self._send_info(session, f"You are {session.player}.")

    async def _handle_move(self, session: ClientSession, payload: Dict[str, object]) -> None:
        index = payload.get('index')
        if not isinstance(index, int):
            await self._send_error(session, "Move index must be an integer.")
            return

        async with self.lock:
            if session.player is None:
                error = "Spectators cannot play. Wait for an open seat."
                await self._send_error(session, error)
                return
            if self.state.winner or self.state.is_draw:
                await self._send_error(session, "Game finished. Reset to play again.")
                return
            if session.player != self.state.turn:
                await self._send_error(session, f"It's {self.state.turn}'s turn.")
                return
            if not 0 <= index <= 8:
                await self._send_error(session, "Index out of range.")
                return
            if self.state.board[index] is not None:
                await self._send_error(session, "Cell already occupied.")
                return

            self._place_piece(index, session.player)
            self._check_outcome()
            if not self.state.winner and not self.state.is_draw:
                self.state.turn = 'O' if self.state.turn == 'X' else 'X'
            state_snapshot = serialize_state(self.state)

        await self._broadcast_state(state_snapshot)

    async def _handle_reset(self, session: ClientSession) -> None:
        async with self.lock:
            self.state = create_initial_state()
            state_snapshot = serialize_state(self.state)
        await self._broadcast_state(state_snapshot)
        await self._broadcast_info(f"{session.name} reset the board.")

    async def _unregister(self, session: ClientSession) -> None:
        async with self.lock:
            removed = self.clients.pop(session.id, None)
            promotions = self._fill_open_slots()
            players_payload = self._build_players_payload()
        if removed:
            logging.info("Client %s disconnected", session.id)
        for promoted, slot in promotions:
            await self._send_info(promoted, f"You are now {slot}.")
        await self._broadcast(players_payload)

    def _place_piece(self, index: int, player: Player) -> None:
        turn_stamp = self.state.turn_number
        self.state.turn_number += 1
        piece = Piece(player=player, index=index, placed_at_turn=turn_stamp)

        player_pieces = self.state.pieces_by_player[player]
        if len(player_pieces) == 3:
            oldest = player_pieces.pop(0)
            self.state.board[oldest.index] = None

        player_pieces.append(piece)
        self.state.board[index] = piece

    def _check_outcome(self) -> None:
        for a, b, c in ALL_LINES:
            p_a = self.state.board[a].player if self.state.board[a] else None
            p_b = self.state.board[b].player if self.state.board[b] else None
            p_c = self.state.board[c].player if self.state.board[c] else None
            if p_a and p_a == p_b == p_c:
                self.state.winner = p_a
                return
        if all(cell is not None for cell in self.state.board):
            self.state.is_draw = True

    def _assign_slot_if_available(self, session: ClientSession) -> bool:
        for target in ('X', 'O'):
            if not any(c.player == target for c in self.clients.values()):
                session.player = target  # type: ignore[assignment]
                return True
        return False

    def _fill_open_slots(self) -> List[Tuple[ClientSession, Player]]:
        promotions: List[Tuple[ClientSession, Player]] = []
        for candidate in self.clients.values():
            if candidate.player is not None:
                continue
            if self._assign_slot_if_available(candidate):
                promotions.append((candidate, candidate.player))  # type: ignore[arg-type]
        return promotions

    def _build_welcome_payload(self, session: ClientSession) -> Dict[str, object]:
        message = f"You are {session.player}." if session.player else "Spectating until a seat opens."
        return {
            'type': 'welcome',
            'you': {
                'id': session.id,
                'name': session.name,
                'player': session.player,
            },
            'state': serialize_state(self.state),
            'players': [
                {'id': c.id, 'name': c.name, 'player': c.player}
                for c in self.clients.values()
            ],
            'message': message,
        }

    def _build_players_payload(self) -> Dict[str, object]:
        players = [
            {'id': c.id, 'name': c.name, 'player': c.player}
            for c in self.clients.values()
        ]
        return {'type': 'players', 'players': players}

    def _sanitize_name(self, raw: str) -> str:
        cleaned = raw.strip()
        if not cleaned:
            return "Player"
        return cleaned[:32]

    async def _broadcast(self, payload: Dict[str, object]) -> None:
        if not self.clients:
            return
        message = json.dumps(payload)
        await asyncio.gather(
            *[self._send_raw(session, message) for session in list(self.clients.values())],
            return_exceptions=True,
        )

    async def _broadcast_state(self, snapshot: Optional[Dict[str, object]] = None) -> None:
        payload = {'type': 'state', 'state': snapshot or serialize_state(self.state)}
        await self._broadcast(payload)

    async def _broadcast_players(self, payload: Optional[Dict[str, object]] = None) -> None:
        await self._broadcast(payload or self._build_players_payload())

    async def _broadcast_info(self, message: str) -> None:
        await self._broadcast({'type': 'info', 'message': message})

    async def _send_error(self, session: ClientSession, message: str) -> None:
        await self._safe_send(session, {'type': 'error', 'message': message})

    async def _send_info(self, session: ClientSession, message: str) -> None:
        await self._safe_send(session, {'type': 'info', 'message': message})

    async def _safe_send(self, session: ClientSession, payload: Dict[str, object]) -> None:
        await self._send_raw(session, json.dumps(payload))

    async def _send_raw(self, session: ClientSession, message: str) -> None:
        try:
            await session.websocket.send(message)
        except websockets.ConnectionClosed:
            pass


async def main() -> None:
    parser = argparse.ArgumentParser(description="Host the Tic-Tac-Toe network game.")
    parser.add_argument('--host', default='0.0.0.0', help='Interface to bind (default: 0.0.0.0)')
    parser.add_argument('--port', type=int, default=8765, help='Port to serve (default: 8765)')
    parser.add_argument('--log-level', default='INFO', help='Logging level (default: INFO)')
    args = parser.parse_args()

    logging.basicConfig(level=getattr(logging, args.log_level.upper(), logging.INFO),
                        format='[%(asctime)s] %(levelname)s: %(message)s')

    server = TicTacToeServer()
    async with websockets.serve(server.handle, host=args.host, port=args.port, ping_interval=20, ping_timeout=20):
        logging.info("Hosting Tic-Tac-Toe on ws://%s:%d", args.host or "localhost", args.port)
        try:
            await asyncio.Future()
        except asyncio.CancelledError:
            logging.info("Server shutdown requested.")


if __name__ == '__main__':
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        logging.info("Server interrupted. Goodbye.")

