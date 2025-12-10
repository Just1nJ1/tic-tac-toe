"use strict";
const ALL_LINES = [
    [0, 1, 2],
    [3, 4, 5],
    [6, 7, 8],
    [0, 3, 6],
    [1, 4, 7],
    [2, 5, 8],
    [0, 4, 8],
    [2, 4, 6],
];
const HUMAN_PLAYER = 'X';
const AI_PLAYER = 'O';
const DIFFICULTY_LABELS = {
    easy: 'Easy',
    medium: 'Medium',
    hard: 'Hard',
};
const root = document.getElementById('board');
const statusEl = document.getElementById('status');
const resetBtn = document.getElementById('resetBtn');
const homeView = document.getElementById('homeView');
const gameView = document.getElementById('gameView');
const networkView = document.getElementById('networkView');
const localGameBtn = document.getElementById('localGameBtn');
const aiCard = document.getElementById('aiCard');
const aiToggleBtn = document.getElementById('aiModeBtn');
const aiDifficultyPanel = document.getElementById('aiDifficultyPanel');
const aiDifficultyButtons = Array.from(document.querySelectorAll('[data-ai-difficulty]'));
const networkBtn = document.getElementById('networkBtn');
const homeFromGameBtn = document.getElementById('homeFromGameBtn');
const homeFromNetworkBtn = document.getElementById('homeFromNetworkBtn');
const modeLabel = document.getElementById('modeLabel');
const difficultyLabel = document.getElementById('difficultyLabel');
const createRoomBtn = document.getElementById('createRoomBtn');
const connectBtn = document.getElementById('connectBtn');
const networkStatus = document.getElementById('networkStatus');
const roomInput = document.getElementById('roomInput');
let state = createInitialState();
let currentScreen = 'home';
let currentMode = null;
let currentDifficulty = 'medium';
let aiMoveHandle = null;
function createInitialState() {
    return {
        board: Array(9).fill(null),
        turn: HUMAN_PLAYER,
        turnNumber: 1,
        piecesByPlayer: { X: [], O: [] },
        winner: null,
        isDraw: false,
    };
}
function idxToRowCol(index) {
    return { row: Math.floor(index / 3), col: index % 3 };
}
function setStatus(text) {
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
        cell.addEventListener('click', () => onCellClick(i));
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
    }
    else if (state.isDraw) {
        setStatus('Draw. Press Reset to play again.');
    }
    else if (currentMode === 'ai' && state.turn === AI_PLAYER) {
        setStatus('AI is thinking…');
    }
    else {
        setStatus(`Turn ${state.turnNumber}: ${state.turn} to move`);
    }
}
function getAgeRank(piece) {
    const list = state.piecesByPlayer[piece.player];
    const pos = list.findIndex(p => p.index === piece.index && p.placedAtTurn === piece.placedAtTurn);
    if (pos === -1)
        return 2;
    return (pos + 1);
}
function onCellClick(index) {
    if (currentScreen !== 'game')
        return;
    if (!currentMode)
        return;
    if (state.winner || state.isDraw)
        return;
    if (state.board[index])
        return;
    if (currentMode === 'ai' && state.turn !== HUMAN_PLAYER)
        return;
    placePiece(state, index, state.turn);
    checkOutcome(state);
    if (!state.winner && !state.isDraw) {
        state.turn = state.turn === 'X' ? 'O' : 'X';
    }
    render();
    maybeScheduleAIMove();
}
function placePiece(targetState, index, player) {
    const piece = { player, index, placedAtTurn: targetState.turnNumber++ };
    const arr = targetState.piecesByPlayer[player];
    if (arr.length === 3) {
        const oldest = arr.shift();
        targetState.board[oldest.index] = null;
    }
    arr.push(piece);
    targetState.board[index] = piece;
}
function evaluateBoard(board) {
    for (const line of ALL_LINES) {
        const [a, b, c] = line;
        const first = board[a]?.player ?? null;
        const second = board[b]?.player ?? null;
        const third = board[c]?.player ?? null;
        if (first && first === second && second === third) {
            return { winner: first, isDraw: false };
        }
    }
    const isDraw = board.every(cell => cell !== null);
    return { winner: null, isDraw };
}
function checkOutcome(targetState) {
    const { winner, isDraw } = evaluateBoard(targetState.board);
    targetState.winner = winner;
    targetState.isDraw = isDraw;
}
function cloneState(source) {
    return {
        board: source.board.map(piece => (piece ? { ...piece } : null)),
        turn: source.turn,
        turnNumber: source.turnNumber,
        piecesByPlayer: {
            X: source.piecesByPlayer.X.map(p => ({ ...p })),
            O: source.piecesByPlayer.O.map(p => ({ ...p })),
        },
        winner: source.winner,
        isDraw: source.isDraw,
    };
}
function getAvailableMoves(targetState) {
    const moves = [];
    for (let i = 0; i < 9; i++) {
        if (!targetState.board[i]) {
            moves.push(i);
        }
    }
    return moves;
}
function scoreBoard(targetState, aiPlayer) {
    const { winner, isDraw } = evaluateBoard(targetState.board);
    if (winner === aiPlayer)
        return 1000;
    if (winner && winner !== aiPlayer)
        return -1000;
    if (isDraw)
        return 0;
    const opponent = aiPlayer === 'X' ? 'O' : 'X';
    let score = 0;
    for (const line of ALL_LINES) {
        let aiCount = 0;
        let oppCount = 0;
        for (const idx of line) {
            const occupant = targetState.board[idx]?.player;
            if (occupant === aiPlayer)
                aiCount++;
            if (occupant === opponent)
                oppCount++;
        }
        if (aiCount > 0 && oppCount === 0) {
            score += aiCount === 2 ? 30 : 8;
        }
        else if (oppCount > 0 && aiCount === 0) {
            score -= oppCount === 2 ? 28 : 6;
        }
    }
    const centerOccupant = targetState.board[4]?.player ?? null;
    if (centerOccupant === aiPlayer)
        score += 4;
    if (centerOccupant === opponent)
        score -= 4;
    return score;
}
function minimax(snapshot, depth, currentPlayer, aiPlayer, alpha, beta) {
    if (snapshot.winner || snapshot.isDraw || depth === 0) {
        return scoreBoard(snapshot, aiPlayer);
    }
    const moves = getAvailableMoves(snapshot);
    if (!moves.length) {
        return scoreBoard(snapshot, aiPlayer);
    }
    const nextPlayer = (player) => (player === 'X' ? 'O' : 'X');
    if (currentPlayer === aiPlayer) {
        let maxEval = -Infinity;
        for (const move of moves) {
            const child = cloneState(snapshot);
            placePiece(child, move, currentPlayer);
            checkOutcome(child);
            const value = minimax(child, depth - 1, nextPlayer(currentPlayer), aiPlayer, alpha, beta);
            maxEval = Math.max(maxEval, value);
            alpha = Math.max(alpha, maxEval);
            if (beta <= alpha)
                break;
        }
        return maxEval;
    }
    let minEval = Infinity;
    for (const move of moves) {
        const child = cloneState(snapshot);
        placePiece(child, move, currentPlayer);
        checkOutcome(child);
        const value = minimax(child, depth - 1, nextPlayer(currentPlayer), aiPlayer, alpha, beta);
        minEval = Math.min(minEval, value);
        beta = Math.min(beta, minEval);
        if (beta <= alpha)
            break;
    }
    return minEval;
}
function computeAIMove(current, difficulty) {
    const moves = getAvailableMoves(current);
    if (!moves.length)
        return null;
    if (difficulty === 'easy') {
        let bestScore = -Infinity;
        const bestMoves = [];
        for (const move of moves) {
            const snapshot = cloneState(current);
            placePiece(snapshot, move, AI_PLAYER);
            checkOutcome(snapshot);
            const score = scoreBoard(snapshot, AI_PLAYER);
            if (score > bestScore) {
                bestScore = score;
                bestMoves.length = 0;
                bestMoves.push(move);
            }
            else if (score === bestScore) {
                bestMoves.push(move);
            }
        }
        return bestMoves[Math.floor(Math.random() * bestMoves.length)];
    }
    const searchDepth = difficulty === 'medium' ? 3 : 5;
    let bestScore = -Infinity;
    const preferredMoves = [];
    for (const move of moves) {
        const snapshot = cloneState(current);
        placePiece(snapshot, move, AI_PLAYER);
        checkOutcome(snapshot);
        const nextPlayer = HUMAN_PLAYER;
        const score = minimax(snapshot, searchDepth - 1, nextPlayer, AI_PLAYER, -Infinity, Infinity);
        if (score > bestScore) {
            bestScore = score;
            preferredMoves.length = 0;
            preferredMoves.push(move);
        }
        else if (score === bestScore) {
            preferredMoves.push(move);
        }
    }
    return preferredMoves[Math.floor(Math.random() * preferredMoves.length)];
}
function maybeScheduleAIMove() {
    if (currentMode !== 'ai')
        return;
    if (state.turn !== AI_PLAYER)
        return;
    if (state.winner || state.isDraw)
        return;
    if (aiMoveHandle !== null)
        return;
    aiMoveHandle = window.setTimeout(() => {
        aiMoveHandle = null;
        const move = computeAIMove(state, currentDifficulty);
        if (typeof move !== 'number')
            return;
        placePiece(state, move, AI_PLAYER);
        checkOutcome(state);
        if (!state.winner && !state.isDraw) {
            state.turn = HUMAN_PLAYER;
        }
        render();
    }, 400);
}
function clearAiTimer() {
    if (aiMoveHandle !== null) {
        window.clearTimeout(aiMoveHandle);
        aiMoveHandle = null;
    }
}
function resetGameState() {
    clearAiTimer();
    state = createInitialState();
    render();
    maybeScheduleAIMove();
}
function showScreen(next) {
    homeView.classList.toggle('hidden', next !== 'home');
    gameView.classList.toggle('hidden', next !== 'game');
    networkView.classList.toggle('hidden', next !== 'network');
    currentScreen = next;
}
function goHome() {
    currentMode = null;
    updateModeLabels();
    clearAiTimer();
    showScreen('home');
}
function showNetwork() {
    currentMode = null;
    updateModeLabels();
    clearAiTimer();
    showScreen('network');
}
function setAiPanel(open) {
    aiCard.dataset.open = open ? 'true' : 'false';
    aiDifficultyPanel.setAttribute('aria-hidden', String(!open));
    aiToggleBtn.setAttribute('aria-expanded', String(open));
}
function markDifficultySelection(value) {
    aiDifficultyButtons.forEach(btn => {
        const isActive = btn.dataset.aiDifficulty === value;
        btn.setAttribute('aria-pressed', String(isActive));
    });
}
function updateModeLabels() {
    if (!currentMode) {
        modeLabel.textContent = 'Select a mode';
        difficultyLabel.classList.add('hidden');
        return;
    }
    modeLabel.textContent = currentMode === 'local' ? 'Local match' : 'Versus AI';
    if (currentMode === 'ai') {
        difficultyLabel.textContent = `${DIFFICULTY_LABELS[currentDifficulty]} AI`;
        difficultyLabel.classList.remove('hidden');
    }
    else {
        difficultyLabel.classList.add('hidden');
    }
}
function startGame(mode, difficulty) {
    currentMode = mode;
    if (mode === 'ai' && difficulty) {
        currentDifficulty = difficulty;
        markDifficultySelection(difficulty);
    }
    setAiPanel(false);
    updateModeLabels();
    showScreen('game');
    resetGameState();
}
function setNetworkStatus(text) {
    networkStatus.textContent = text;
}
resetBtn.addEventListener('click', resetGameState);
localGameBtn.addEventListener('click', () => startGame('local'));
aiToggleBtn.addEventListener('click', () => {
    const isOpen = aiCard.dataset.open === 'true';
    setAiPanel(!isOpen);
});
aiDifficultyButtons.forEach(btn => {
    btn.addEventListener('click', () => {
        const level = btn.dataset.aiDifficulty;
        startGame('ai', level);
    });
});
networkBtn.addEventListener('click', showNetwork);
homeFromGameBtn.addEventListener('click', goHome);
homeFromNetworkBtn.addEventListener('click', goHome);
createRoomBtn.addEventListener('click', () => {
    const room = Math.floor(1000 + Math.random() * 9000);
    roomInput.value = String(room);
    setNetworkStatus(`Room ${room} created. Share the code to invite a friend.`);
});
connectBtn.addEventListener('click', () => {
    const roomCode = roomInput.value.trim();
    if (!roomCode) {
        setNetworkStatus('Enter a room number to connect.');
        return;
    }
    setNetworkStatus(`Attempting to connect to room ${roomCode}… (not implemented)`);
});
showScreen('home');
markDifficultySelection(currentDifficulty);
setAiPanel(false);
updateModeLabels();
render();
