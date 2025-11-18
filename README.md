# Tic-Tac-Toe (3 Piece Cap)

This project now supports both local play and online play through a lightweight Python WebSocket host.

## Local development

```bash
cd /testbed
npm install
npm run build
npm run serve   # serves dist/ at http://localhost:5174
```

Open the served page in your browser to play locally or connect to a host.

## Hosting a network game

```bash
cd /testbed/server
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python host.py --host 0.0.0.0 --port 8765
```

Share the resulting `ws://<host>:<port>` URL with friends. Each browser client can enter the URL and a display name in the new **Network play** panel, press **Connect**, and the host will assign marks (`X`/`O`) to the first two players. Additional connections become spectators until a seat opens.

### Controls

- **Reset** – resets the local board when offline, or asks the host to reset when online.
- **Connect / Disconnect** – join or leave the current host.
- **Play Local** – drop back to offline two-player mode instantly.

The status line under the board reflects whether it's your turn or if you're waiting on the opponent or host.

