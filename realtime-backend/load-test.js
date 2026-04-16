import { io } from "socket.io-client";

const URL = "https://api.botbattleroyale.me";

const NUM_CLIENTS = 200;

let connected = 0;

for (let i = 0; i < NUM_CLIENTS; i++) {
  const socket = io(URL, {
    transports: ["websocket"],
    reconnection: true,
    auth: {
        token: "eyJhbGciOiJIUzI1NiJ9.eyJ1c2VyX2lkIjoiNjlkMjk1OGY3YzU2NDkyZjk4ZmRlYjI0IiwiZXhwIjoxNzc2NDMwODg1fQ.d7KqcYwyINK8-9XfeHDm8wMFKXibW5MrbZZ3Dc_XSzs"
    }
  });

  socket.on("connect", () => {
    connected++;
    console.log(`Connected: ${connected}`);

    setInterval(() => {
      socket.emit("ping", { time: Date.now() });
    }, 2000);
  });

  socket.on("connect_error", (err) => {
    console.log("Error:", err.message);
  });

  socket.on("disconnect", () => {
    connected--;
    console.log(`Disconnected: ${connected}`);
  });
}