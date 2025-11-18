type Player = 'X' | 'O';

type CellIndex = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

type GameMode = 'local' | 'network';

type Piece = {
  player: Player;
  index: number; // 0..8
  placedAtTurn: number;
};

type GameState = {
  board: (Piece | null)[]; // length 9
  turn: Player;
  turnNumber: number; // increments each move
  piecesByPlayer: Record<Player, Piece[]>; // ordered oldest -> newest
  winner: Player | null;
  isDraw: boolean;
};

type PlayerSummary = {
  id: string;
  name: string;
  player: Player | null;
};

type ServerMessage =
  | {
      type: 'welcome';
      you: { id: string; name: string; player: Player | null };
      state: GameState;
      players: PlayerSummary[];
      message?: string;
    }
  | { type: 'state'; state: GameState }
  | { type: 'players'; players: PlayerSummary[] }
  | { type: 'info'; message: string }
  | { type: 'error'; message: string };

type ClientMessage =
  | { type: 'join'; name: string }
  | { type: 'make_move'; index: number }
  | { type: 'reset' };

const ALL_LINES: number[][] = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
];

const root = document.getElementById('board') as HTMLDivElement;
const statusEl = document.getElementById('status') as HTMLDivElement;
const resetBtn = document.getElementById('resetBtn') as HTMLButtonElement;
const serverUrlInput = document.getElementById('serverUrl') as HTMLInputElement;
const playerNameInput = document.getElementById('playerName') as HTMLInputElement;
const connectBtn = document.getElementById('connectBtn') as HTMLButtonElement;
const disconnectBtn = document.getElementById('disconnectBtn') as HTMLButtonElement;
const localModeBtn = document.getElementById('localModeBtn') as HTMLButtonElement;
const networkStatusEl = document.getElementById('networkStatus') as HTMLDivElement;
const playerRoleEl = document.getElementById('playerRole') as HTMLDivElement;
const playerListEl = document.getElementById('playerList') as HTMLUListElement;

let mode: GameMode = 'local';
let state: GameState = createInitialState();
let socket: WebSocket | null = null;
let myPlayer: Player | null = null;
let clientId: string | null = null;
let players: PlayerSummary[] = [];
let pendingConnection = false;

function createInitialState(): GameState {
  return {
    board: Array(9).fill(null),
    turn: 'X',
    turnNumber: 1,
    piecesByPlayer: { X: [], O: [] },
    winner: null,
    isDraw: false,
  };
}

function idxToRowCol(index: number): { row: number; col: number } {
  return { row: Math.floor(index / 3), col: index % 3 };
}

function setStatus(text: string) {
  statusEl.textContent = text;
}

function render() {
  root.innerHTML = '';
  for (let i = 0; i < 9; i++) {
    const cell = document.createElement('button');
    cell.className = 'cell';
    cell.role = 'gridcell';
    const { row, col } = idxToRowCol(i);
    cell.setAttribute('aria-rowindex', String(row + 1));
    cell.setAttribute('aria-colindex', String(col + 1));
    cell.addEventListener('click', () => onCellClick(i as CellIndex));

    const piece = state.board[i];
    if (piece) {
      const pieceEl = document.createElement('div');
      const ageRank = getAgeRank(piece);
      pieceEl.className = `piece ${piece.player.toLowerCase()} age-${ageRank}`;
      pieceEl.textContent = piece.player;
      cell.appendChild(pieceEl);
    }
    root.appendChild(cell);
  }

  if (mode === 'network') {
    if (state.winner) {
      const ending =
        state.winner === myPlayer
          ? 'You win!'
          : myPlayer
            ? `${state.winner} wins.`
            : `${state.winner} wins.`;
      setStatus(`${ending} Ask host to reset or press Reset.`);
    } else if (state.isDraw) {
      setStatus('Draw online game. Press Reset to start over.');
    } else if (!socket || socket.readyState !== WebSocket.OPEN) {
      setStatus('Connecting to host…');
    } else if (!myPlayer) {
      setStatus(`Spectating online. ${state.turn} to move.`);
    } else if (state.turn === myPlayer) {
      setStatus(`Your turn (${myPlayer}). Click a free square.`);
    } else {
      setStatus(`Waiting for ${state.turn} to play…`);
    }
  } else {
    if (state.winner) {
      setStatus(`Winner: ${state.winner}. Press Reset to play again.`);
    } else if (state.isDraw) {
      setStatus('Draw. Press Reset to play again.');
    } else {
      setStatus(`Turn ${state.turnNumber}: ${state.turn} to move`);
    }
  }
}

function getAgeRank(piece: Piece): 1 | 2 | 3 {
  const list = state.piecesByPlayer[piece.player];
  // list is oldest -> newest. We want lightest for oldest, darkest for newest
  const pos = list.findIndex(p => p.index === piece.index && p.placedAtTurn === piece.placedAtTurn);
  if (pos === -1) return 2;
  const rank = (pos + 1) as 1 | 2 | 3; // 1 oldest, 3 newest
  return rank;
}

function onCellClick(index: CellIndex) {
  if (state.winner || state.isDraw) return;
  if (state.board[index]) return; // cannot place on occupied cell

  if (mode === 'local') {
    placePiece(index, state.turn);
    checkOutcome();
    if (!state.winner && !state.isDraw) {
      state.turn = state.turn === 'X' ? 'O' : 'X';
    }
    render();
    return;
  }

  if (!socket || socket.readyState !== WebSocket.OPEN) return;
  if (!myPlayer) {
    setNetworkStatus('You are spectating. Wait for a seat to open.');
    return;
  }
  if (state.turn !== myPlayer) {
    setNetworkStatus(`Not your turn. Waiting for ${state.turn}.`);
    return;
  }
  sendToServer({ type: 'make_move', index });
}

function placePiece(index: number, player: Player) {
  const turnStamp = state.turnNumber++;
  const piece: Piece = { player, index, placedAtTurn: turnStamp };

  // If player already has 3, remove oldest
  const arr = state.piecesByPlayer[player];
  if (arr.length === 3) {
    const oldest = arr.shift()!; // remove oldest from list
    state.board[oldest.index] = null; // clear from board
  }

  arr.push(piece);
  state.board[index] = piece;

  // Recompute ages is implicit via array order
}

function checkOutcome() {
  // win if any line is filled by same player's current 3 on board
  for (const line of ALL_LINES) {
    const [a, b, c] = line;
    const pA = state.board[a]?.player ?? null;
    const pB = state.board[b]?.player ?? null;
    const pC = state.board[c]?.player ?? null;
    if (pA && pA === pB && pB === pC) {
      state.winner = pA;
      return;
    }
  }

  // draw: board has no empty cells and no winner
  if (state.board.every(cell => cell !== null)) {
    state.isDraw = true;
  }
}

function resetGame() {
  if (mode === 'network' && socket && socket.readyState === WebSocket.OPEN) {
    sendToServer({ type: 'reset' });
    return;
  }
  state = createInitialState();
  render();
}

function connectToServer() {
  const url = serverUrlInput.value.trim();
  if (!url) {
    setNetworkStatus('Enter a server URL to connect.');
    return;
  }
  if (socket && socket.readyState === WebSocket.OPEN) {
    setNetworkStatus('Already connected.');
    return;
  }
  try {
    socket = new WebSocket(url);
  } catch (err) {
    console.error('Failed to open socket', err);
    setNetworkStatus('Invalid WebSocket URL');
    return;
  }
  mode = 'network';
  pendingConnection = true;
  setNetworkStatus('Connecting…');
  updateControls();
  socket.addEventListener('open', handleSocketOpen);
  socket.addEventListener('close', handleSocketClose);
  socket.addEventListener('error', handleSocketError);
  socket.addEventListener('message', handleSocketMessage);
}

function handleSocketOpen() {
  pendingConnection = false;
  updateControls();
  const submittedName = playerNameInput.value.trim();
  const defaultName = `Player-${Math.floor(Math.random() * 999)}`;
  sendToServer({ type: 'join', name: submittedName || defaultName });
  setNetworkStatus('Connected. Waiting for host…');
}

function handleSocketClose(ev: CloseEvent) {
  if (mode !== 'network') return;
  const reason = ev.reason || 'Connection closed.';
  setNetworkStatus(reason);
  switchToLocalMode({ shouldReset: true, reason: 'Offline mode' });
}

function handleSocketError() {
  if (mode !== 'network') return;
  setNetworkStatus('WebSocket error. Falling back to local play.');
  switchToLocalMode({ shouldReset: true, reason: 'Offline mode' });
}

function handleSocketMessage(ev: MessageEvent) {
  try {
    const payload: ServerMessage = JSON.parse(ev.data);
    switch (payload.type) {
      case 'welcome':
        clientId = payload.you.id;
        myPlayer = payload.you.player;
        players = payload.players;
        applyServerState(payload.state);
        if (payload.message) {
          setNetworkStatus(payload.message);
        } else {
          setNetworkStatus(myPlayer ? `Connected as ${myPlayer}` : 'Spectating online game');
        }
        updatePlayerList();
        break;
      case 'state':
        applyServerState(payload.state);
        break;
      case 'players':
        players = payload.players;
        updatePlayerList();
        break;
      case 'info':
        setNetworkStatus(payload.message);
        break;
      case 'error':
        setNetworkStatus(`Error: ${payload.message}`);
        break;
      default:
        break;
    }
  } catch (err) {
    console.error('Bad message from server', err);
  }
}

function sendToServer(msg: ClientMessage) {
  if (!socket || socket.readyState !== WebSocket.OPEN) return;
  socket.send(JSON.stringify(msg));
}

function applyServerState(payload: GameState) {
  // Clone to avoid accidental mutation of shared references
  const board = payload.board.map(piece => (piece ? { ...piece } : null));
  const piecesByPlayer: Record<Player, Piece[]> = {
    X: payload.piecesByPlayer.X.map(p => ({ ...p })),
    O: payload.piecesByPlayer.O.map(p => ({ ...p })),
  };
  state = {
    board,
    turn: payload.turn,
    turnNumber: payload.turnNumber,
    piecesByPlayer,
    winner: payload.winner,
    isDraw: payload.isDraw,
  };
  render();
}

function updatePlayerList() {
  playerListEl.innerHTML = '';
  if (mode === 'local') {
    const li = document.createElement('li');
    li.textContent = 'Offline mode: invite friends by sharing the host URL.';
    playerListEl.appendChild(li);
    playerRoleEl.textContent = 'You are playing locally';
    return;
  }
  if (!players.length) {
    const li = document.createElement('li');
    li.textContent = 'No players connected yet.';
    playerListEl.appendChild(li);
  } else {
    for (const player of players) {
      const li = document.createElement('li');
      const badge = player.player ?? '–';
      const you = player.id === clientId ? ' (you)' : '';
      li.textContent = `${badge} · ${player.name}${you}`;
      playerListEl.appendChild(li);
    }
  }
  playerRoleEl.textContent = myPlayer ? `You are ${myPlayer}` : 'You are spectating';
}

function setNetworkStatus(msg: string) {
  networkStatusEl.textContent = msg;
}

function switchToLocalMode(options?: { shouldReset?: boolean; reason?: string }) {
  if (socket) {
    socket.close();
  }
  socket = null;
  pendingConnection = false;
  mode = 'local';
  myPlayer = null;
  clientId = null;
  players = [];
  setNetworkStatus(options?.reason ?? 'Offline mode');
  if (options?.shouldReset ?? true) {
    state = createInitialState();
    render();
  } else {
    render();
  }
  updatePlayerList();
  updateControls();
}

function updateControls() {
  const connected = socket?.readyState === WebSocket.OPEN;
  const connecting = socket?.readyState === WebSocket.CONNECTING || pendingConnection;
  connectBtn.disabled = Boolean(connecting || connected);
  disconnectBtn.disabled = !(connecting || connected);
  localModeBtn.disabled = mode === 'local';
}

resetBtn.addEventListener('click', resetGame);
connectBtn.addEventListener('click', connectToServer);
disconnectBtn.addEventListener('click', () => {
  switchToLocalMode({ shouldReset: true, reason: 'Offline mode' });
});
localModeBtn.addEventListener('click', () => {
  switchToLocalMode({ shouldReset: true, reason: 'Offline mode' });
});

updatePlayerList();
updateControls();
render();


