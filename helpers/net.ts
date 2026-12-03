import type { Socket } from "node:net";

export const connectedWithin = (socket: Socket, peer: string, timeoutMs: number) =>
  new Promise<Socket>((resolve, reject) => {
    const fail = (error: Error) => {
      clearTimeout(timer);

      reject(error);
    };

    const timer = setTimeout(() => {
      socket.off("error", fail);

      socket.destroy();

      reject(new Error(`${peer} did not accept the connection in time`));
    }, timeoutMs);

    socket.once("connect", () => {
      clearTimeout(timer);

      socket.off("error", fail);

      resolve(socket);
    });

    socket.once("error", fail);
  });
