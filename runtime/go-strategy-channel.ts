import { Duplex } from "node:stream";

type Client = { digest: string; stream: Duplex };
type Turn = { client: Client; command?: Buffer };

// A client corresponds to one immutable StudyReader and its verified caches.
// Only strategy uses this transport. The much longer hybrid subscription
// stream (root, EV, EQ) keeps a different process and cancellation boundary.
export class StrategyChannel {
  private readonly clients = new Set<Client>();
  private readonly queue: Turn[] = [];
  private selected?: Client;
  private current?: Turn;
  private ack?: Buffer;
  private bytes = 0;

  constructor(private readonly wire: Duplex) {
    wire.once("close", () => {
      for (const client of this.clients) client.stream.destroy();
      this.queue.length = 0;
    });
    wire.on("data", (chunk: Buffer) => this.receive(chunk));
    wire.resume();
  }

  get closed() {
    return this.wire.destroyed;
  }

  open(digest: string) {
    if (this.clients.size >= 32 || this.closed)
      throw Object.assign(Error("Study reader busy"), { code: "BUSY" });
    const stream: Duplex = new Duplex({
      read() {},
      write: (command: Buffer, _, done) => {
        // StudyReader issues one complete JSON object at a time. No path,
        // mode or second command can be smuggled through this boundary.
        if (
          command[0] !== 123 ||
          command.length > 16384 ||
          command.indexOf(10) !== command.length - 1 ||
          this.closed ||
          this.queue.length >= 64
        ) {
          stream.destroy();
        } else {
          this.queue.push({ client, command });
          this.dispatch();
        }
        done();
      },
    });
    const client = { digest, stream };
    this.clients.add(client);
    stream.once("close", () => {
      this.clients.delete(client);
      // Never risk reading a late reply as the answer to the next request.
      if (!this.clients.size || this.current?.client === client)
        this.wire.destroy();
    });
    this.queue.push({ client });
    this.dispatch();
    return stream;
  }

  private dispatch() {
    if (this.current || this.closed) return;
    let turn;
    do {
      turn = this.queue.shift();
    } while (turn?.client.stream.destroyed);
    if (!turn) return;
    this.current = turn;
    const { client, command } = turn;
    if (this.selected !== client) {
      // Forward the actual Core greeting on first open. A returning client
      // must see a successful new bind before its next command goes out.
      if (command) this.ack = Buffer.alloc(0);
      this.wire.write("strategy " + client.digest + "\n");
    } else if (command) {
      this.wire.write(command);
    } else {
      this.wire.destroy();
    }
  }

  // There is exactly one outstanding frame. Stream large ranges directly to
  // their owner. Only an internal rebind greeting is assembled in memory.
  private receive(chunk: Buffer) {
    const turn = this.current;
    const lf = chunk.indexOf(10);
    this.bytes += chunk.length;
    if (
      !turn ||
      turn.client.stream.destroyed ||
      (lf !== -1 && lf !== chunk.length - 1) ||
      this.bytes > (this.ack ? 1024 : 16 << 20)
    ) {
      this.wire.destroy();
      return;
    }
    if (this.ack) this.ack = Buffer.concat([this.ack, chunk]);
    else turn.client.stream.push(chunk);
    if (lf === -1) return;
    this.bytes = 0;
    this.selected = turn.client;
    if (this.ack) {
      try {
        const reply = JSON.parse(this.ack.toString("utf8"));
        if (
          reply.ready !== true ||
          reply.mode !== "strategy" ||
          reply.profile !== "fixed-policy-lazy/1" ||
          Object.keys(reply).length !== 3
        )
          throw Error("Invalid strategy greeting");
      } catch {
        this.wire.destroy();
        return;
      }
      this.ack = undefined;
      this.wire.write(turn.command!);
      return;
    }
    this.current = undefined;
    this.dispatch();
  }
}
