import * as net from "node:net";
import { randomBytes, timingSafeEqual } from "node:crypto";


export interface WindowsRControlListener {
    port: number;
    token: string;
    connect: () => Promise<net.Socket>;
    close: () => void;
}


export const createWindowsRControlListener = async function(): Promise<WindowsRControlListener> {
    const token = randomBytes(32).toString("hex");
    const credential = Buffer.from(token + "\n");
    const connections = new Set<net.Socket>();
    let available: net.Socket | undefined;
    let wake: (() => void) | undefined;
    let closed = false;

    const server = net.createServer((socket) => {
        connections.add(socket);
        socket.setTimeout(2500, () => socket.destroy());
        socket.on("error", () => socket.destroy());
        socket.once("close", () => {
            connections.delete(socket);
            if (available === socket) available = undefined;
        });

        const authenticate = function(): void {
            const received: Buffer | null = socket.read(credential.length);
            if (!received) return;
            socket.removeListener("readable", authenticate);

            if (closed || available || received.length !== credential.length
                || !timingSafeEqual(received, credential)) {
                socket.destroy();
                return;
            }

            socket.setTimeout(0);
            available = socket;
            wake?.();
        };
        socket.on("readable", authenticate);
    });
    server.maxConnections = 8;

    const close = function(): void {
        if (closed) return;
        closed = true;
        server.close();
        for (const socket of connections) socket.destroy();
        wake?.();
    };
    try {
        await new Promise<void>((resolve, reject) => {
            server.once("error", reject);
            server.listen(0, "127.0.0.1", () => {
                server.removeListener("error", reject);
                server.on("error", close);
                resolve();
            });
        });
    } catch (error) {
        close();
        throw error;
    }
    server.unref();

    const connect = async function(): Promise<net.Socket> {
        if (!available && !closed) {
            await new Promise<void>((resolve) => {
                const timer = setTimeout(() => wake?.(), 5000);
                wake = () => {
                    clearTimeout(timer);
                    wake = undefined;
                    resolve();
                };
            });
        }
        const socket = available;
        available = undefined;
        if (!socket || socket.destroyed) {
            throw new Error("Windows R did not connect to the local control socket.");
        }
        return socket;
    };

    return { port: (server.address() as net.AddressInfo).port, token, connect, close };
};
