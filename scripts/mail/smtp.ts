import { connect as netConnect, type Socket } from "node:net";
import { connect as tlsConnect } from "node:tls";
import { buildMessage, validEmail, type MailMessage } from "./message.ts";
import { signMessage } from "./dkim.ts";

export type SmtpConfig = {
  host: string;
  port: number;
  user?: string;
  password?: string;
  dkim?: { selector: string; privateKey: string };
  tls: "starttls" | "tls" | "none";
  from: string;
  timeoutMs?: number;
};

type Waiter = { resolve: (line: string) => void; reject: (error: Error) => void };

class SmtpStream {
  private buffer = "";
  private lines: string[] = [];
  private waiters: Waiter[] = [];
  private failure?: Error;
  private socket: Socket;

  private onData = (chunk: string | Buffer) => {
    this.buffer += chunk.toString();
    let index: number;
    while ((index = this.buffer.indexOf("\n")) >= 0) {
      const line = this.buffer.slice(0, index).replace(/\r$/, "");
      this.buffer = this.buffer.slice(index + 1);
      const waiter = this.waiters.shift();
      if (waiter) waiter.resolve(line);
      else this.lines.push(line);
    }
  };
  private onError = (error: Error) => this.fail(error);
  private onClose = () => this.fail(Error("SMTP connection closed"));

  constructor(socket: Socket) {
    this.socket = socket;
    this.attach(socket);
  }

  private attach(socket: Socket) {
    socket.setEncoding("utf8");
    socket.on("data", this.onData);
    socket.on("error", this.onError);
    socket.on("close", this.onClose);
  }

  private detach(socket: Socket) {
    socket.off("data", this.onData);
    socket.off("error", this.onError);
    socket.off("close", this.onClose);
  }

  private fail(error: Error) {
    if (this.failure) return;
    this.failure = error;
    for (const waiter of this.waiters.splice(0)) waiter.reject(error);
  }

  static async open(config: SmtpConfig) {
    const plain = config.tls === "tls"
      ? tlsConnect({ host: config.host, port: config.port, servername: config.host })
      : netConnect({ host: config.host, port: config.port });
    const stream = new SmtpStream(plain);
    plain.setTimeout(config.timeoutMs ?? 15000, () => plain.destroy(Error("SMTP timeout")));
    await new Promise<void>((resolve, reject) => {
      const event = config.tls === "tls" ? "secureConnect" : "connect";
      plain.once(event, () => resolve());
      plain.once("error", reject);
    });
    return stream;
  }

  private line() {
    if (this.lines.length) return Promise.resolve(this.lines.shift()!);
    if (this.failure) return Promise.reject(this.failure);
    return new Promise<string>((resolve, reject) => this.waiters.push({ resolve, reject }));
  }

  async response() {
    const lines: string[] = [];
    while (true) {
      const line = await this.line();
      lines.push(line);
      if (/^\d{3} /.test(line)) return { code: Number(line.slice(0, 3)), lines };
      if (!/^\d{3}-/.test(line)) throw Error("Invalid SMTP response");
    }
  }

  write(data: string) {
    return new Promise<void>((resolve, reject) => {
      this.socket.write(data, (error) => error ? reject(error) : resolve());
    });
  }

  async command(line: string, expected: number[]) {
    await this.write(line + "\r\n");
    const response = await this.response();
    if (!expected.includes(response.code)) throw Error("SMTP error " + response.code);
    return response;
  }

  async startTls(host: string) {
    this.detach(this.socket);
    this.buffer = "";
    this.socket = await new Promise<Socket>((resolve, reject) => {
      const secure = tlsConnect({ socket: this.socket, servername: host, rejectUnauthorized: true });
      const onError = (error: Error) => reject(error);
      secure.once("error", onError);
      secure.once("secureConnect", () => {
        secure.off("error", onError);
        resolve(secure);
      });
    });
    this.attach(this.socket);
  }

  close() {
    this.socket.destroy();
  }
}

function authMethods(lines: string[]) {
  for (const line of lines) {
    const text = line.slice(4).trim().toUpperCase();
    if (text.startsWith("AUTH")) return text.slice(4).split(/[\s=]+/).filter(Boolean);
  }
  return [];
}

async function authenticate(stream: SmtpStream, config: SmtpConfig, lines: string[]) {
  if (!config.user) return;
  const methods = authMethods(lines);
  if (methods.includes("PLAIN")) {
    const token = Buffer.from("\0" + config.user + "\0" + (config.password ?? ""), "utf8").toString("base64");
    await stream.command("AUTH PLAIN " + token, [235]);
    return;
  }
  if (methods.includes("LOGIN")) {
    await stream.command("AUTH LOGIN", [334]);
    await stream.command(Buffer.from(config.user, "utf8").toString("base64"), [334]);
    await stream.command(Buffer.from(config.password ?? "", "utf8").toString("base64"), [235]);
    return;
  }
  throw Error("SMTP AUTH is not supported");
}

function checkedAddress(value: string, label: string) {
  const address = value.trim();
  if (!validEmail(address)) throw Error("Invalid " + label + " address");
  return address;
}

export async function sendMail(config: SmtpConfig, message: Omit<MailMessage, "from">) {
  const from = checkedAddress(config.from, "from");
  const to = checkedAddress(message.to, "to");
  const raw = buildMessage({ from, to, subject: message.subject, text: message.text });
  const body = config.dkim ? await signMessage(raw, from, config.dkim) : raw;
  const stream = await SmtpStream.open(config);
  try {
    const greeting = await stream.response();
    if (greeting.code !== 220) throw Error("SMTP greeting failed");
    let ehlo = await stream.command("EHLO max26", [250]);
    if (config.tls === "starttls") {
      await stream.command("STARTTLS", [220]);
      await stream.startTls(config.host);
      ehlo = await stream.command("EHLO max26", [250]);
    }
    await authenticate(stream, config, ehlo.lines);
    await stream.command("MAIL FROM:<" + from + ">", [250]);
    await stream.command("RCPT TO:<" + to + ">", [250, 251]);
    await stream.command("DATA", [354]);
    const stuffed = body.replace(/\r\n$/, "").split("\r\n").map((line) => line.startsWith(".") ? "." + line : line).join("\r\n");
    await stream.write(stuffed + "\r\n.\r\n");
    const accepted = await stream.response();
    if (accepted.code !== 250) throw Error("SMTP message rejected");
    await stream.write("QUIT\r\n").catch(() => {});
  } finally {
    stream.close();
  }
}
