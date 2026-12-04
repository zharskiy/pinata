import { X509Certificate } from "node:crypto";
import { rootCertificates } from "node:tls";
import { describe, expect, it } from "vitest";

const base64Lines = (raw: Buffer) =>
  `-----BEGIN CERTIFICATE-----\n${(raw.toString("base64").match(/.{1,64}/g) ?? []).join("\n")}\n-----END CERTIFICATE-----\n`;

describe("the TLS probe's certificate text", () => {
  it("is the base64 of the certificate's DER in 64-character lines, for every Node root certificate", () => {
    const raws = rootCertificates.map((pem) => new X509Certificate(pem).raw);

    expect(raws.length).toBeGreaterThan(100);
    expect(raws.map((raw) => new X509Certificate(raw).toString())).toEqual(raws.map(base64Lines));
  });
});
