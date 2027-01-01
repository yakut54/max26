import { randomUUID } from "node:crypto";

export type MailMessage = { from: string; to: string; subject: string; text: string };

export function validEmail(value: string) {
  return /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(value);
}

function cleanHeader(value: string) {
  return value.replace(/[\r\n]+/g, " ").trim();
}

function base64Lines(text: string) {
  const encoded = Buffer.from(text, "utf8").toString("base64");
  return encoded.replace(/.{1,76}/g, "$&\r\n").trimEnd();
}

export function buildMessage(message: MailMessage) {
  const from = cleanHeader(message.from);
  const to = cleanHeader(message.to);
  const domain = from.split("@")[1] ?? "localhost";
  const headers = [
    "From: " + from,
    "To: " + to,
    "Subject: =?UTF-8?B?" + Buffer.from(cleanHeader(message.subject), "utf8").toString("base64") + "?=",
    "Date: " + new Date().toUTCString(),
    "Message-ID: <" + randomUUID() + "@" + domain + ">",
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=utf-8",
    "Content-Transfer-Encoding: base64",
  ];
  return headers.join("\r\n") + "\r\n\r\n" + base64Lines(message.text);
}
