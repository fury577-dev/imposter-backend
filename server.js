const WebSocket = require("ws");
const { v4: uuidv4 } = require("uuid");

const PORT = process.env.PORT || 8080;
const wss = new WebSocket.Server({ port: PORT });

console.log("IMPOSTER.EXE backend running on port", PORT);

const rooms = new Map();

function createRoom() {
  const roomId = uuidv4().slice(0, 6);
  const room = {
    id: roomId,
    players: new Map(),
    phase: "lobby",
    votes: new Map(),
  };
  rooms.set(roomId, room);
  return room;
}

function assignRoles(room) {
  const players = [...room.players.values()];
  const bugIndex = Math.floor(Math.random() * players.length);

  players.forEach((p, i) => {
    p.role = i === bugIndex ? "bug" : "dev";
    p.socket.send(JSON.stringify({ type: "role", role: p.role }));
  });
}

function broadcast(room, data) {
  room.players.forEach((p) => {
    p.socket.send(JSON.stringify(data));
  });
}

wss.on("connection", (socket) => {
  let currentRoom = null;
  let player = null;

  socket.on("message", (raw) => {
    const data = JSON.parse(raw.toString());

    if (data.type === "join") {
      if (!currentRoom) currentRoom = createRoom();

      player = {
        name: `dev_${uuidv4().slice(0, 3)}`,
        role: null,
        socket,
      };

      currentRoom.players.set(socket, player);

      socket.send(JSON.stringify({ type: "joined", name: player.name }));

      broadcast(currentRoom, {
        type: "system",
        message: `${player.name} joined`,
      });

      if (currentRoom.players.size >= 4) {
        currentRoom.phase = "chat";
        assignRoles(currentRoom);
        broadcast(currentRoom, { type: "system", message: "GAME STARTED" });
      }
    }

    if (data.type === "chat" && currentRoom?.phase === "chat") {
      broadcast(currentRoom, {
        type: "chat",
        from: player.name,
        message: data.message,
      });
    }

    if (data.type === "start_vote") {
      currentRoom.phase = "vote";
      currentRoom.votes.clear();
      broadcast(currentRoom, { type: "system", message: "CODE_REVIEW()" });
    }

    if (data.type === "vote" && currentRoom.phase === "vote") {
      currentRoom.votes.set(player.name, data.target);
      if (currentRoom.votes.size === currentRoom.players.size) endGame(currentRoom);
    }
  });

  socket.on("close", () => {
    if (currentRoom && player) {
      currentRoom.players.delete(socket);
    }
  });
});

function endGame(room) {
  const tally = {};
  room.votes.forEach((t) => (tally[t] = (tally[t] || 0) + 1));

  const eliminated = Object.keys(tally).sort((a, b) => tally[b] - tally[a])[0];
  const eliminatedPlayer = [...room.players.values()].find(p => p.name === eliminated);

  const result = eliminatedPlayer.role === "bug" ? "DEVS WIN" : "BUG WINS";

  broadcast(room, {
    type: "result",
    eliminated,
    role: eliminatedPlayer.role,
    result,
  });

  room.phase = "ended";
}
