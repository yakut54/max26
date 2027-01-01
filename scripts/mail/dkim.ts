import { createPrivateKey } from "node:crypto";
import { createTransport } from "nodemailer";

export async function signMessage(raw: string, from: string, dkim: { selector: string; privateKey: string }) {
  const domainName = from.split("@")[1];
  if (!domainName || !/^[a-z0-9][a-z0-9-]{0,62}$/i.test(dkim.selector)) throw Error("Invalid DKIM identity");
  const key = createPrivateKey(dkim.privateKey);
  if (key.asymmetricKeyType !== "rsa" || (key.asymmetricKeyDetails?.modulusLength ?? 0) < 2048)
    throw Error("Invalid DKIM key");
  const transport = createTransport({ streamTransport: true, newline: "windows", buffer: true });
  const { message } = await transport.sendMail({
    raw,
    dkim: {
      domainName,
      keySelector: dkim.selector,
      privateKey: dkim.privateKey,
      headerFieldNames: "from:to:subject:mime-version:content-type:content-transfer-encoding",
    },
  });
  if (!Buffer.isBuffer(message)) throw Error("DKIM signing failed");
  const signed = message.toString("utf8");
  if (!signed.startsWith("DKIM-Signature:")) throw Error("DKIM signature missing");
  return signed;
}
