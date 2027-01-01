import test from "node:test";
import assert from "node:assert/strict";
import { createServer, type Socket } from "node:net";
import { once } from "node:events";
import { sendMail } from "../mail/smtp.ts";
import { buildMessage } from "../mail/message.ts";
import { renderMail } from "../mail/templates.ts";

function fakeSmtp() {
  let received = "";
  let auth = "";
  const server = createServer((socket: Socket) => {
    socket.on("error", () => {});
    socket.write("220 test ESMTP\r\n");
    let buffer = "";
    let dataMode = false;
    socket.on("data", (chunk) => {
      buffer += chunk.toString();
      while (true) {
        const index = buffer.indexOf("\r\n");
        if (index < 0) break;
        const line = buffer.slice(0, index);
        buffer = buffer.slice(index + 2);
        if (dataMode) {
          if (line === ".") {
            dataMode = false;
            socket.write("250 queued\r\n");
          } else {
            received += line + "\r\n";
          }
          continue;
        }
        if (line.startsWith("EHLO")) socket.write("250-test\r\n250-AUTH PLAIN LOGIN\r\n250 8BITMIME\r\n");
        else if (line.startsWith("AUTH PLAIN")) { auth = line; socket.write("235 ok\r\n"); }
        else if (line.startsWith("AUTH LOGIN")) socket.write("334 VXNlcm5hbWU6\r\n");
        else if (line.startsWith("MAIL FROM")) socket.write("250 ok\r\n");
        else if (line.startsWith("RCPT TO")) socket.write("250 ok\r\n");
        else if (line === "DATA") { dataMode = true; socket.write("354 go\r\n"); }
        else if (line === "QUIT") { socket.write("221 bye\r\n"); socket.end(); }
        else socket.write("235 ok\r\n");
      }
    });
  });
  return {
    server,
    state: () => ({ received, auth }),
  };
}

test("SMTP client sends a UTF-8 message with AUTH PLAIN", async () => {
  const mock = fakeSmtp();
  mock.server.listen(0, "127.0.0.1");
  await once(mock.server, "listening");
  const address = mock.server.address();
  assert.ok(address && typeof address !== "string");
  try {
    const rendered = renderMail("confirm_email", "https://max26.exali54.ru", "secret-token");
    await sendMail({
      host: "127.0.0.1",
      port: address.port,
      user: "mailer",
      password: "smtp-password",
      tls: "none",
      from: "noreply@max26.exali54.ru",
    }, { to: "user@example.test", ...rendered });
    const { received, auth } = mock.state();
    assert.equal(auth, "AUTH PLAIN " + Buffer.from("\0mailer\0smtp-password").toString("base64"));
    assert.match(received, /To: user@example\.test\r\n/);
    const body = received.split("\r\n\r\n")[1]!.replace(/\r\n/g, "");
    const text = Buffer.from(body, "base64").toString("utf8");
    assert.match(text, /https:\/\/max26\.exali54\.ru\/confirm-email\?token=secret-token/);
    assert.match(text, /24 часа/);
  } finally {
    mock.server.close();
  }
});

test("message builder encodes the subject and rejects invalid addresses", async () => {
  const raw = buildMessage({
    from: "noreply@max26.exali54.ru",
    to: "user@example.test",
    subject: "Восстановление пароля\r\nBcc: evil@example.test",
    text: "Текст письма",
  });
  const lines = raw.split("\r\n\r\n")[0]!.split("\r\n");
  const subject = lines.find((line) => line.startsWith("Subject: "))!;
  const encoded = subject.slice("Subject: =?UTF-8?B?".length, -2);
  assert.equal(Buffer.from(encoded, "base64").toString("utf8"), "Восстановление пароля Bcc: evil@example.test");
  assert.equal(lines.some((line) => line.startsWith("Bcc:")), false);
  const mock = fakeSmtp();
  await assert.rejects(sendMail({
    host: "127.0.0.1", port: 1, tls: "none", from: "noreply@max26.exali54.ru", timeoutMs: 500,
  }, { to: "not an address", ...renderMail("reset_password", "https://max26.exali54.ru", "t") }));
  mock.server.close();
});
