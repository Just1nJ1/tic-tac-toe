type Player = 'X' | 'O';

type CellIndex = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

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

let state: GameState = createInitialState();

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

  if (state.winner) {
    setStatus(`Winner: ${state.winner}. Press Reset to play again.`);
  } else if (state.isDraw) {
    setStatus('Draw. Press Reset to play again.');
  } else {
    setStatus(`Turn ${state.turnNumber}: ${state.turn} to move`);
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

  const existing = state.board[index];
  if (existing) return; // cannot place on occupied cell

  placePiece(index, state.turn);
  checkOutcome();
  if (!state.winner && !state.isDraw) {
    state.turn = state.turn === 'X' ? 'O' : 'X';
  }
  render();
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

function reset() {
  state = createInitialState();
  render();
}

resetBtn.addEventListener('click', reset);
render();


